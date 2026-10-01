// src/screens/DashboardScreen.tsx
import React, { useState, useCallback, useMemo, useEffect } from "react";
import { View, StyleSheet, ScrollView, Alert, RefreshControl, Image, TouchableOpacity } from "react-native";
import { Text, Card, FAB, Button, List, Divider, SegmentedButtons, IconButton, Portal, Dialog, Modal, Switch } from "react-native-paper";
import { useFocusEffect } from "@react-navigation/native";
import { PieChart } from "react-native-gifted-charts";
import DateTimePicker from '@react-native-community/datetimepicker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DraggableFlatList, { ScaleDecorator } from 'react-native-draggable-flatlist';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { useDatabase } from "../context/DatabaseContext";
import { 
    getAccounts, getAllTransactions, deleteTransaction, getCategories,
    processScheduledPayments, getPendingApprovals, approvePendingPayment, rejectPendingPayment
} from '../database/services';
import { Account, Transaction, Category, PendingApproval } from "../types/database";
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { posthog } from '../config/posthog';

type TimeFilter = "DAY" | "WEEK" | "MONTH" | "CUSTOM";
type AccountFilter = "ALL" | "CASH" | "BANK";
type WidgetId = 'PENDING' | 'BALANCES' | 'IOUS' | 'ACTIONS' | 'CHART' | 'LEDGER';

interface WidgetConfig {
    id: WidgetId;
    title: string;
    visible: boolean;
}

const DEFAULT_LAYOUT: WidgetConfig[] = [
    { id: 'PENDING', title: 'Pending Approvals', visible: true },
    { id: 'BALANCES', title: 'Account Balances', visible: true },
    { id: 'IOUS', title: 'Active IOUs', visible: true },
    { id: 'ACTIONS', title: 'Quick Actions', visible: true },
    { id: 'CHART', title: 'Spending Chart & Summary', visible: true },
    { id: 'LEDGER', title: 'Recent Transactions', visible: true },
];

export default function DashboardScreen({ navigation }: any) {
  const { isDbReady } = useDatabase();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<PendingApproval[]>([]);

  // Layout State
  const [layout, setLayout] = useState<WidgetConfig[]>(DEFAULT_LAYOUT);
  const [isEditingLayout, setIsEditingLayout] = useState(false);

  const [timeFilter, setTimeFilter] = useState<TimeFilter>("MONTH");
  const [accountFilter, setAccountFilter] = useState<AccountFilter>("ALL");
  
  const [customStart, setCustomStart] = useState(new Date());
  const [customEnd, setCustomEnd] = useState(new Date());
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);

  const [refreshing, setRefreshing] = useState(false);
  const [balanceBreakdownType, setBalanceBreakdownType] = useState<'BANK' | 'CASH' | null>(null);

  const [selectedTxDetails, setSelectedTxDetails] = useState<Transaction | null>(null);
  const [isTxDialogVisible, setIsTxDialogVisible] = useState(false);
  const [animatingTx, setAnimatingTx] = useState<Transaction | null>(null); 
  
  const [selectedMonthDate, setSelectedMonthDate] = useState(new Date()); 
  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  
  // Load Layout on Boot
  useEffect(() => {
      const loadLayout = async () => {
          try {
              const savedLayout = await AsyncStorage.getItem('@dashboard_layout');
              if (savedLayout) setLayout(JSON.parse(savedLayout));
          } catch (e) {
              console.error("Failed to load layout", e);
          }
      };
      loadLayout();
  }, []);

  // Save Layout automatically when it changes
  useEffect(() => {
      AsyncStorage.setItem('@dashboard_layout', JSON.stringify(layout));
  }, [layout]);

  const shiftMonth = useCallback((direction: number) => {
      setSelectedMonthDate(prev => {
          const newDate = new Date(prev);
          newDate.setMonth(newDate.getMonth() + direction);
          return newDate;
      });
  }, []);

  const formatDate = useCallback((dateString: string) => {
    const d = new Date(dateString);
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }, []);

  const loadDashboardData = useCallback(async () => {
    if (!isDbReady) return;
    try {
        await processScheduledPayments();
        const [fetchedPending, fetchedAccounts, fetchedTransactions, fetchedCategories] = await Promise.all([
            getPendingApprovals(), getAccounts(), getAllTransactions(), getCategories()
        ]);
        
        setPendingApprovals(fetchedPending);
        setAccounts(fetchedAccounts);
        setTransactions(fetchedTransactions);
        setCategories(fetchedCategories);
    } catch (error) {
        console.error("Dashboard Load Error:", error);
    }
  }, [isDbReady]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadDashboardData();
    setRefreshing(false);
  }, [loadDashboardData]);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      if (isActive) loadDashboardData();
      return () => { isActive = false; };
    }, [loadDashboardData])
  );

  const handleApprove = async (id: number) => {
      try {
          await approvePendingPayment(id);
          posthog?.capture('scheduled_payment_approved');
          await loadDashboardData();
      } catch (error) {
          Alert.alert("Error", "Could not approve payment.");
      }
  };

  const handleReject = async (id: number) => {
      Alert.alert("Skip Payment", "Are you sure you want to skip this scheduled payment?", [
          { text: "Cancel", style: "cancel" },
          { text: "Skip", style: "destructive", onPress: async () => {
              try {
                  await rejectPendingPayment(id);
                  posthog?.capture('scheduled_payment_rejected');
                  await loadDashboardData();
              } catch (error) {
                  Alert.alert("Error", "Could not reject payment.");
              }
          }}
      ]);
  };

  // --- CORE BALANCES ---
  const { cashBalance, bankBalance, iouAccounts, creditBalance, totalYouOwe, totalTheyOwe } = useMemo(() => {
      let cash = 0, bank = 0, credit = 0, youOwe = 0, theyOwe = 0;
      const ious: Account[] = [];
      
      accounts.forEach(a => {
          if (a.type === 'CASH') cash += a.balance;
          else if (a.type === 'BANK') bank += a.balance;
          else if (a.type === 'CREDIT') credit += a.balance;
          else if (a.type === 'IOU') {
              if (a.balance !== 0) ious.push(a);
              if (a.balance < 0) youOwe += Math.abs(a.balance);
              if (a.balance > 0) theyOwe += a.balance;
          }
      });
      return { cashBalance: cash, bankBalance: bank, iouAccounts: ious, creditBalance: credit, totalYouOwe: youOwe, totalTheyOwe: theyOwe };
  }, [accounts]);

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
        return tDate.getMonth() === selectedMonthDate.getMonth() && 
               tDate.getFullYear() === selectedMonthDate.getFullYear();
      } else if (timeFilter === "CUSTOM") {
        const start = new Date(customStart);
        start.setHours(0, 0, 0, 0);
        const end = new Date(customEnd);
        end.setHours(23, 59, 59, 999);
        return tDate >= start && tDate <= end;
      }
      return true;
    });
  }, [transactions, accounts, timeFilter, accountFilter, customStart, customEnd, selectedMonthDate]);

  const { periodIncome, periodExpense } = useMemo(() => {
      let income = 0;
      let expense = 0;
      filteredTransactions.forEach(t => {
          if (t.type === 'INCOME') income += t.amount;
          if (t.type === 'EXPENSE') expense += t.amount;
      });
      return { periodIncome: income, periodExpense: expense };
  }, [filteredTransactions]);

  const categoryChartData = useMemo(() => {
    const expenseTxs = filteredTransactions.filter((t) => t.type === "EXPENSE");
    const totals: Record<string, number> = {};
    
    expenseTxs.forEach((t) => {
      const catId = t.category_id ? t.category_id.toString() : 'uncategorized';
      totals[catId] = (totals[catId] || 0) + t.amount;
    });

    const data = Object.keys(totals).map(catId => {
      if (catId === 'uncategorized') return { value: totals[catId], color: '#999', text: 'Other', icon: 'help-circle-outline' };
      const cat = categories.find(c => c.id.toString() === catId);
      return {
        value: totals[catId],
        color: cat?.color || '#999',
        text: cat?.name || 'Other',
        icon: cat?.icon || 'folder'
      };
    });

    return data.sort((a, b) => b.value - a.value);
  }, [filteredTransactions, categories]);

  const handleDeleteTransaction = (id: number) => {
    Alert.alert("Delete", "Are you sure?", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
          try {
              await deleteTransaction(id);
              await loadDashboardData();
          } catch (error) {
              Alert.alert('Error', 'Failed to delete transaction.');
          }
      }}
    ]);
  };

  const modalData = useMemo(() => {
      if (!animatingTx) return null;
      const activeCategory = animatingTx.category_id ? categories.find(c => c.id === animatingTx.category_id) : null;
      return {
          headerBgColor: animatingTx.type === 'TRANSFER' ? '#ede7f6' : (activeCategory?.color ? activeCategory.color + '15' : '#ffebee'),
          iconName: animatingTx.type === 'TRANSFER' ? 'swap-horizontal' : (activeCategory?.icon || 'receipt'),
          primaryColor: animatingTx.type === 'TRANSFER' ? '#6200ee' : (activeCategory?.color || (animatingTx.type === 'EXPENSE' ? '#d32f2f' : '#2e7d32')),
          activeCategoryName: activeCategory?.name || 'Uncategorized',
          fromAccount: accounts.find(a => a.id === animatingTx.account_id)?.name || 'Unknown Account',
          toAccount: accounts.find(a => a.id === animatingTx.to_account_id)?.name || 'Unknown Account'
      };
  }, [animatingTx, categories, accounts]);

  // --- MODULAR RENDER FUNCTIONS ---
  const renderPending = () => {
      if (pendingApprovals.length === 0) return null;
      return (
        <Card style={styles.inboxCard} key="PENDING">
            <View style={styles.inboxHeaderRow}>
                <MaterialCommunityIcons name="bell-alert" size={20} color="#ff3b30" />
                <Text variant="titleMedium" style={styles.inboxTitle}>
                    {pendingApprovals.length} Scheduled Payment{pendingApprovals.length > 1 ? 's' : ''} Due
                </Text>
            </View>
            <Divider style={{ marginVertical: 8 }} />
            {pendingApprovals.map((pending, index) => (
                <View key={pending.id}>
                    <View style={styles.pendingItemRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.pendingItemTitle}>{pending.title}</Text>
                            <Text style={styles.pendingItemDesc}>{formatDate(pending.due_date)}</Text>
                        </View>
                        <Text style={[styles.pendingItemAmount, { color: pending.type === 'EXPENSE' ? '#ff3b30' : '#34c759' }]}>
                            ₹{pending.amount.toFixed(0)}
                        </Text>
                    </View>
                    <View style={styles.pendingActionRow}>
                        <Button mode="text" compact textColor="#999" onPress={() => handleReject(pending.id)}>Skip</Button>
                        <Button mode="contained" compact buttonColor="#6200ee" onPress={() => handleApprove(pending.id)}>Approve</Button>
                    </View>
                    {index < pendingApprovals.length - 1 && <Divider style={{ marginVertical: 12 }} />}
                </View>
            ))}
        </Card>
      );
  };

  const renderBalances = () => (
      <View style={styles.balanceRow} key="BALANCES">
          <Card style={[styles.balanceCard, { backgroundColor: "#6200ee" }]} onPress={() => setBalanceBreakdownType('BANK')}>
            <View style={styles.balanceCardInner}>
              <View style={styles.balanceIconContainer}>
                <MaterialCommunityIcons name="bank" size={28} color="rgba(255,255,255,0.85)" />
              </View>
              <View style={styles.balanceTextContainer}>
                <Text variant="bodySmall" style={styles.balanceLabel}>Bank</Text>
                <Text variant="titleLarge" style={styles.balanceAmount} numberOfLines={1} adjustsFontSizeToFit>₹{bankBalance.toFixed(0)}</Text>
              </View>
            </View>
          </Card>
          
          <Card style={[styles.balanceCard, { backgroundColor: "#03dac6" }]} onPress={() => setBalanceBreakdownType('CASH')}>
            <View style={styles.balanceCardInner}>
              <View style={styles.balanceIconContainer}>
                <MaterialCommunityIcons name="cash-multiple" size={28} color="rgba(0,0,0,0.6)" />
              </View>
              <View style={styles.balanceTextContainer}>
                <Text variant="bodySmall" style={styles.balanceLabelDark}>Cash</Text>
                <Text variant="titleLarge" style={styles.balanceAmountDark} numberOfLines={1} adjustsFontSizeToFit>₹{cashBalance.toFixed(0)}</Text>
              </View>
            </View>
          </Card>
      </View>
  );

  const renderIOUs = () => {
      if (iouAccounts.length === 0) return null;
      return (
          <View style={{ marginHorizontal: 12, marginBottom: 12 }} key="IOUS">
            <Text variant="labelSmall" style={{ color: '#888', marginBottom: 4, marginLeft: 4, textTransform: 'uppercase' }}>Active IOUs</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {iouAccounts.map(iou => {
                    const theyOweYou = iou.balance > 0;
                    return (
                        <Card key={iou.id} style={{ backgroundColor: '#fff', borderRadius: 8, minWidth: 120 }}>
                            <View style={{ padding: 10, paddingVertical: 8, flexDirection: 'row', alignItems: 'center' }}>
                                <MaterialCommunityIcons name={theyOweYou ? "arrow-bottom-left" : "arrow-top-right"} size={16} color={theyOweYou ? "#34c759" : "#ff3b30"} style={{ marginRight: 6 }} />
                                <View>
                                    <Text variant="bodySmall" style={{ color: '#555', fontWeight: '500' }} numberOfLines={1}>{iou.name}</Text>
                                    <Text variant="labelMedium" style={{ color: theyOweYou ? '#34c759' : '#ff3b30', fontWeight: 'bold' }}>
                                        {theyOweYou ? '+' : ''}₹{iou.balance.toFixed(0)}
                                    </Text>
                                </View>
                            </View>
                        </Card>
                    );
                })}
            </ScrollView>
        </View>
      );
  };

  const renderActions = () => (
      <View style={styles.actionButtonsRow} key="ACTIONS">
        <Button mode="outlined" compact icon="swap-horizontal" onPress={() => navigation.navigate('AddTransfer')} style={styles.actionBtn}>Transfer</Button>
        <Button mode="text" compact icon="plus" onPress={() => navigation.navigate('AddAccount')} style={styles.actionBtn}>Add Account</Button>
      </View>
  );

  const renderChart = () => {
      if (accounts.length === 0) return null;
      const isCurrentMonth = selectedMonthDate.getMonth() === new Date().getMonth() && selectedMonthDate.getFullYear() === new Date().getFullYear();
      
      return (
          <View key="CHART">
            {/* FILTERS */}
            <View style={styles.filterContainer}>
              <SegmentedButtons
                value={accountFilter}
                onValueChange={(val) => setAccountFilter(val as AccountFilter)}
                buttons={[ { value: "ALL", icon: "wallet-outline" }, { value: "BANK", icon: "bank" }, { value: "CASH", icon: "cash-multiple" } ]}
                style={styles.segment} density="small"
              />
              <SegmentedButtons
                  value={timeFilter}
                  onValueChange={(val) => setTimeFilter(val)}
                  buttons={[ { value: 'DAY', label: 'Today' }, { value: 'WEEK', label: 'Week' }, { value: 'MONTH', label: 'Month' }, { value: 'CUSTOM', label: 'Custom' } ]}
                  style={ styles.segment } density="small"
              />
            </View>

            {/* MONTH / CUSTOM DATE SELECTORS */}
            {timeFilter === 'MONTH' && (
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}>
                    <IconButton icon="chevron-left" size={26} iconColor="#6200ee" onPress={() => shiftMonth(-1)} />
                    <Text variant="titleMedium" style={{ minWidth: 140, textAlign: 'center', fontWeight: 'bold', color: '#333' }}>
                        {monthNames[selectedMonthDate.getMonth()]} {selectedMonthDate.getFullYear()}
                    </Text>
                    <IconButton icon="chevron-right" size={26} iconColor={isCurrentMonth ? "#ccc" : "#6200ee"} disabled={isCurrentMonth} onPress={() => shiftMonth(1)} />
                </View>
            )}

            {timeFilter === 'CUSTOM' && (
              <View style={styles.customDateRow}>
                <Button mode="outlined" compact onPress={() => setShowStartPicker(true)} style={{flex: 1}}>{formatDate(customStart.toISOString())}</Button>
                <Text style={{alignSelf: 'center', marginHorizontal: 8, fontSize: 12}}>to</Text>
                <Button mode="outlined" compact onPress={() => setShowEndPicker(true)} style={{flex: 1}}>{formatDate(customEnd.toISOString())}</Button>
              </View>
            )}

            {/* CHART CARD */}
            <Card style={styles.chartCard}>
              <View style={styles.tightChartContent}>
                {categoryChartData.length > 0 ? (
                  <View style={styles.chartRow}>
                    <View style={styles.chartLeft}>
                        <PieChart data={categoryChartData} donut radius={55} innerRadius={35} showText={false} 
                        centerLabelComponent={() => {
                        const total = categoryChartData.reduce((sum, item) => sum + item.value, 0);
                            return (
                                <View style={{justifyContent: 'center', alignItems: 'center'}}>
                                    <Text style={{fontSize: 10, color: '#999'}}>Total</Text>
                                    <Text style={{fontSize: 12, fontWeight: 'bold', color: '#333'}}>₹{total >= 1000 ? (total/1000).toFixed(1) + 'k' : total.toFixed(0)}</Text>
                                </View>
                            );
                        }}
                        />
                    </View>
                    <View style={styles.legendRight}>
                        {categoryChartData.map((item, index) => (
                            <View key={index} style={styles.legendRow}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                                    <View style={[styles.legendColorBox, { backgroundColor: item.color }]} />
                                    <MaterialCommunityIcons name={item.icon as any} size={14} color="#666" style={{ marginHorizontal: 4 }} />
                                    <Text variant="bodySmall" numberOfLines={1} style={{ flexShrink: 1 }}>{item.text}</Text>
                                </View>
                                <Text variant="labelMedium" style={{ fontWeight: 'bold' }}>₹{item.value.toFixed(0)}</Text>
                            </View>
                        ))}
                    </View>
                  </View>
                ) : (
                  <Text variant="bodySmall" style={styles.noDataText}>No expenses to chart in this period.</Text>
                )}

                <Divider style={{ marginVertical: 12, backgroundColor: '#f0f0f0' }} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingHorizontal: 4 }}>
                    <View style={{ width: '48%', marginBottom: 12 }}>
                        <Text variant="labelSmall" style={{ color: '#888', textTransform: 'uppercase' }}>Period Income</Text>
                        <Text variant="titleMedium" style={{ color: '#34c759', fontWeight: 'bold' }}>+₹{periodIncome.toFixed(0)}</Text>
                    </View>
                    <View style={{ width: '48%', marginBottom: 12 }}>
                        <Text variant="labelSmall" style={{ color: '#888', textTransform: 'uppercase' }}>Period Expense</Text>
                        <Text variant="titleMedium" style={{ color: '#ff3b30', fontWeight: 'bold' }}>-₹{periodExpense.toFixed(0)}</Text>
                    </View>
                    <View style={{ width: '48%' }}>
                        <Text variant="labelSmall" style={{ color: '#888', textTransform: 'uppercase' }}>Credit Used</Text>
                        <Text variant="titleMedium" style={{ color: '#6200ee', fontWeight: 'bold' }}>₹{Math.abs(creditBalance).toFixed(0)}</Text>
                    </View>
                    <View style={{ width: '48%' }}>
                        <Text variant="labelSmall" style={{ color: '#888', textTransform: 'uppercase' }}>Net IOU</Text>
                        <Text variant="titleMedium" style={{ color: (totalTheyOwe - totalYouOwe) >= 0 ? '#34c759' : '#ff3b30', fontWeight: 'bold' }}>
                            {(totalTheyOwe - totalYouOwe) >= 0 ? '+' : ''}₹{(totalTheyOwe - totalYouOwe).toFixed(0)}
                        </Text>
                    </View>
                </View>
              </View>
            </Card>
          </View>
      );
  };

  const renderLedger = () => {
      if (accounts.length === 0) return null;
      return (
          <Card style={styles.listCard} key="LEDGER">
              {filteredTransactions.length === 0 ? (
                <View style={styles.tightCardContent}>
                    <Text variant="bodySmall" style={styles.noDataText}>No transactions match filters.</Text>
                </View>
              ) : (
                filteredTransactions.map((t, index) => {
                  let catName = 'Uncategorized';
                  let iconName = 'help-circle-outline';
                  let iconColor = '#999999';
                  let bgColor = '#f0f0f0';

                  if (t.type === 'TRANSFER') {
                      catName = 'Transfer';
                      iconName = 'swap-horizontal';
                      iconColor = '#6200ee';
                      bgColor = '#e0d4fc';
                  } else if (t.category_id) {
                      const cat = categories.find(c => c.id === t.category_id);
                      if (cat) {
                          catName = cat.name;
                          iconName = cat.icon || 'folder';
                          iconColor = cat.color || '#6200ee';
                          bgColor = cat.color ? cat.color + '20' : '#f0f0f0'; 
                      }
                  }

                  return (
                    <View key={t.id}>
                      <List.Item
                        title={t.title}
                        onPress={() => { setSelectedTxDetails(t); setAnimatingTx(t); setIsTxDialogVisible(true); }}
                        titleStyle={{ fontSize: 14, fontWeight: '600', color: '#333' }}
                        description={`${formatDate(t.date)} • ${catName}`}
                        descriptionStyle={{ fontSize: 11, color: '#888' }}
                        style={{ paddingVertical: 6, paddingHorizontal: 12 }}
                        left={() => (
                          <View style={[styles.transactionIconBox, { backgroundColor: bgColor }]}>
                              <MaterialCommunityIcons name={iconName as any} size={18} color={iconColor} />
                          </View>
                        )}
                        right={() => (
                          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Text style={[styles.transactionAmount, { color: t.type === 'EXPENSE' ? '#ff3b30' : '#34c759' }]}>
                                {t.type === 'EXPENSE' ? '-' : '+'}₹{t.amount.toFixed(0)}
                            </Text>
                            <IconButton icon="pencil-outline" iconColor="#aaa" size={16} style={styles.denseIcon} 
                              onPress={() => {
                                  if (t.type === 'TRANSFER') navigation.navigate('AddTransfer', { transferToEdit: t });
                                  else navigation.navigate('AddTransaction', { transactionToEdit: t });
                              }} 
                            />                            
                            <IconButton icon="trash-can-outline" iconColor="#ff3b30" size={16} style={styles.denseIcon} onPress={() => handleDeleteTransaction(t.id)} />
                        </View>
                        )}
                      />
                      {index < filteredTransactions.length - 1 && <Divider />}
                    </View>
                  );
                })
              )}
          </Card>
      );
  };

  return (
    <View style={styles.container}>
      <ScrollView 
        showsVerticalScrollIndicator={false}
        refreshControl={ <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#6200ee']} /> }
      >
        
        {/* DYNAMIC LAYOUT ENGINE */}
        {layout.filter(w => w.visible).map(widget => {
            switch(widget.id) {
                case 'PENDING': return renderPending();
                case 'BALANCES': return renderBalances();
                case 'IOUS': return renderIOUs();
                case 'ACTIONS': return renderActions();
                case 'CHART': return renderChart();
                case 'LEDGER': return renderLedger();
                default: return null;
            }
        })}

        {accounts.length === 0 && (
          <Card style={styles.emptyCard}>
            <View style={styles.tightCardContent}>
              <Text variant="bodyMedium" style={styles.emptyText}>No accounts found. Add one to get started!</Text>
              <Button mode="contained" compact onPress={() => navigation.navigate('AddAccount')} style={styles.testBtn}>Add First Account</Button>
            </View>
          </Card>
        )}

        {/* EDIT LAYOUT TRIGGER */}
        <Button 
            mode="text" 
            icon="tune-variant" 
            textColor="#888" 
            style={styles.editLayoutBtn} 
            onPress={() => setIsEditingLayout(true)}
        >
            Customize Dashboard
        </Button>

        <View style={styles.bottomPadding} />
      </ScrollView>
      
      <FAB icon="plus" color="#ffffff" style={styles.fab} onPress={() => navigation.navigate("AddTransaction")} />    
      
      <Portal>
        {/* --- EDIT LAYOUT MODAL --- */}
        <Modal 
            visible={isEditingLayout} 
            onDismiss={() => setIsEditingLayout(false)} 
            contentContainerStyle={styles.editLayoutModal}
        >
            <GestureHandlerRootView style={{ flex: 1 }}>
                <View style={styles.editLayoutHeader}>
                    <Text variant="titleLarge" style={{ fontWeight: 'bold' }}>Customize Layout</Text>
                    <Text variant="bodySmall" style={{ color: '#666', marginTop: 4 }}>Drag to reorder. Toggle to hide sections.</Text>
                </View>
                
                <View style={{ flex: 1, minHeight: 350 }}>
                    <DraggableFlatList
                        data={layout}
                        onDragEnd={({ data }) => setLayout(data)}
                        keyExtractor={(item) => item.id}
                        showsVerticalScrollIndicator={false}
                        renderItem={({ item, drag, isActive }) => (
                            <ScaleDecorator>
                                <View style={[styles.editRow, isActive && { backgroundColor: '#f0f0f0', elevation: 2 }]}>
                                    <TouchableOpacity onLongPress={drag} style={styles.dragHandle}>
                                        <MaterialCommunityIcons name="drag-horizontal" size={24} color="#aaa" />
                                    </TouchableOpacity>
                                    <Text style={{ flex: 1, fontSize: 16, color: '#333' }}>{item.title}</Text>
                                    <Switch
                                        value={item.visible}
                                        color="#6200ee"
                                        onValueChange={(val) => {
                                            const newLayout = layout.map(w => w.id === item.id ? { ...w, visible: val } : w);
                                            setLayout(newLayout);
                                        }}
                                    />
                                </View>
                                <Divider />
                            </ScaleDecorator>
                        )}
                    />
                </View>

                <Button mode="contained" buttonColor="#6200ee" style={{ marginTop: 16 }} onPress={() => setIsEditingLayout(false)}>
                    Done
                </Button>
            </GestureHandlerRootView>
        </Modal>

        {showStartPicker && ( <DateTimePicker value={customStart} mode="date" display="default" onChange={(e, date) => { setShowStartPicker(false); if (date) setCustomStart(date); }} /> )}
        {showEndPicker && ( <DateTimePicker value={customEnd} mode="date" display="default" onChange={(e, date) => { setShowEndPicker(false); if (date) setCustomEnd(date); }} /> )}

        {/* BANK / CASH BREAKDOWN MODAL */}
        <Modal visible={balanceBreakdownType !== null} onDismiss={() => setBalanceBreakdownType(null)} contentContainerStyle={styles.breakdownModal}>
            <Text variant="titleMedium" style={styles.modalTitle}>
                {balanceBreakdownType === 'BANK' ? 'Bank Accounts' : 'Cash Accounts'}
            </Text>
            <ScrollView style={{ maxHeight: 300 }} showsVerticalScrollIndicator={false}>
              {accounts.filter((a) => a.type === balanceBreakdownType).map((acc) => (
                  <View key={acc.id}>
                    <List.Item
                      title={acc.name}
                      titleStyle={{ fontSize: 16, color: '#333' }}
                      left={(props) => <List.Icon {...props} icon={balanceBreakdownType === 'BANK' ? 'bank-outline' : 'wallet-outline'} color={balanceBreakdownType === 'BANK' ? '#6200ee' : '#03dac6'} />}
                      right={() => <Text style={{ fontWeight: 'bold', alignSelf: 'center', fontSize: 16 }}>₹{acc.balance.toFixed(0)}</Text>}
                    />
                    <Divider />
                  </View>
                ))}
                {accounts.filter((a) => a.type === balanceBreakdownType).length === 0 && (
                    <Text style={{ textAlign: 'center', color: '#999', marginTop: 20 }}>No accounts found.</Text>
                )}
            </ScrollView>
            <Button onPress={() => setBalanceBreakdownType(null)} textColor="#6200ee" style={{ marginTop: 8 }}>Close</Button>
        </Modal>

        {/* PREMIUM TRANSACTION DETAILS MODAL */}
        <Modal 
            visible={isTxDialogVisible} 
            onDismiss={() => setIsTxDialogVisible(false)} 
            contentContainerStyle={styles.txModal}
        >
            <View style={{ backgroundColor: modalData?.headerBgColor, padding: 24, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.05)' }}>
                <View style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center', marginBottom: 12, borderWidth: 1, borderColor: '#eee' }}>
                    <MaterialCommunityIcons name={modalData?.iconName as any} size={28} color={modalData?.primaryColor} />
                </View>
                <Text variant="titleMedium" style={{ color: '#555', marginBottom: 4, textAlign: 'center' }}>
                    {animatingTx?.title}
                </Text>
                <Text variant="displaySmall" style={{ color: modalData?.primaryColor, fontWeight: '900' }}>
                    {animatingTx?.type === 'EXPENSE' ? '-' : animatingTx?.type === 'INCOME' ? '+' : ''}₹{animatingTx?.amount?.toFixed(2) || '0.00'}
                </Text>
            </View>

            <View style={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16 }}>
                <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 350 }}>
                    <View style={{ backgroundColor: '#fff', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#eee', gap: 12 }}>
                        
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Text variant="labelMedium" style={{ color: '#888' }}>Date & Time</Text>
                            <Text variant="bodyMedium" style={{ fontWeight: '600', color: '#333' }}>
                                {animatingTx ? formatDate(animatingTx.date) : ''}
                            </Text>
                        </View>
                        <Divider />
                        
                        {animatingTx?.type !== 'TRANSFER' && (
                            <>
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <Text variant="labelMedium" style={{ color: '#888' }}>Category</Text>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: modalData?.headerBgColor, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}>
                                        <MaterialCommunityIcons name={modalData?.iconName as any} size={14} color={modalData?.primaryColor} style={{ marginRight: 4 }} />
                                        <Text variant="bodySmall" style={{ fontWeight: 'bold', color: modalData?.primaryColor }}>
                                            {modalData?.activeCategoryName}
                                        </Text>
                                    </View>
                                </View>
                                <Divider />
                            </>
                        )}

                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Text variant="labelMedium" style={{ color: '#888' }}>
                                {animatingTx?.type === 'TRANSFER' ? 'From' : 'Account'}
                            </Text>
                            <Text variant="bodyMedium" style={{ fontWeight: '600', color: '#333' }}>
                                {modalData?.fromAccount}
                            </Text>
                        </View>
                        
                        {animatingTx?.type === 'TRANSFER' && animatingTx?.to_account_id && (
                            <>
                                <Divider />
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <Text variant="labelMedium" style={{ color: '#888' }}>To</Text>
                                    <Text variant="bodyMedium" style={{ fontWeight: '600', color: '#333' }}>
                                        {modalData?.toAccount}
                                    </Text>
                                </View>
                            </>
                        )}
                        
                        {animatingTx?.notes && (
                            <>
                                <Divider />
                                <View>
                                    <Text variant="labelMedium" style={{ color: '#888', marginBottom: 4 }}>Notes</Text>
                                    <Text variant="bodyMedium" style={{ color: '#555', fontStyle: 'italic' }}>"{animatingTx.notes}"</Text>
                                </View>
                            </>
                        )}
                    </View>

                    {animatingTx?.image_uri && (
                        <View style={{ marginTop: 20, backgroundColor: '#fff', padding: 12, paddingBottom: 30, borderRadius: 8, borderWidth: 1, borderColor: '#eee' }}>
                            <Image source={{ uri: animatingTx.image_uri }} style={{ width: '100%', height: 200, backgroundColor: '#000' }} resizeMode="cover" />
                            <Text variant="labelSmall" style={{ color: '#999', textAlign: 'center', marginTop: 12, fontFamily: 'monospace' }}>ATTACHED RECEIPT</Text>
                        </View>
                    )}
                </ScrollView>
            </View>

            <View style={{ flexDirection: 'row', padding: 16, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#f0f0f0' }}>
                <Button mode="outlined" style={{ flex: 1, marginRight: 8, borderColor: '#ccc' }} textColor="#555" onPress={() => setIsTxDialogVisible(false)}>
                    Close
                </Button>
                <Button mode="contained" style={{ flex: 1, marginLeft: 8 }} buttonColor="#6200ee" icon="pencil" onPress={() => {
                        setIsTxDialogVisible(false);
                        setTimeout(() => {
                            if (animatingTx?.type === 'TRANSFER') {
                                navigation.navigate('AddTransfer', { transferToEdit: animatingTx });
                            } else {
                                navigation.navigate('AddTransaction', { transactionToEdit: animatingTx });
                            }
                        }, 150); 
                    }}>
                    Edit
                </Button>
            </View>
        </Modal>
      </Portal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f5f5f5" },
  
  inboxCard: { marginHorizontal: 12, marginTop: 12, padding: 12, backgroundColor: '#fff3f2', borderWidth: 1, borderColor: '#ffcdc9' },
  inboxHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  inboxTitle: { color: '#ff3b30', fontWeight: 'bold' },
  pendingItemRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  pendingItemTitle: { fontSize: 16, fontWeight: '600', color: '#333' },
  pendingItemDesc: { fontSize: 12, color: '#666' },
  pendingItemAmount: { fontSize: 18, fontWeight: 'bold' },
  pendingActionRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12 },

  tightCardContent: { padding: 10 },
  tightChartContent: { padding: 12 },

  balanceRow: { flexDirection: "row", padding: 12, paddingBottom: 8, gap: 8, marginTop: 4 },
  balanceCard: { flex: 1 },
  balanceCardInner: { flexDirection: 'row', alignItems: 'center', padding: 10, paddingVertical: 12 },
  balanceIconContainer: { flex: 0.3, alignItems: 'center', justifyContent: 'center' },
  balanceTextContainer: { flex: 0.7, paddingLeft: 8 },
  
  balanceLabel: { color: "#e0e0e0", marginBottom: 0 },
  balanceAmount: { color: "#ffffff", fontWeight: "bold" },
  balanceLabelDark: { color: "#333", marginBottom: 0 },
  balanceAmountDark: { color: "#000", fontWeight: "bold" },
  
  actionButtonsRow: { flexDirection: 'row', paddingHorizontal: 12, marginBottom: 12, gap: 8 },
  actionBtn: { flex: 1 },

  emptyCard: { marginHorizontal: 12, marginTop: 4 },
  emptyText: { textAlign: "center", marginBottom: 12, color: "#666" },
  testBtn: { alignSelf: "center" },
  
  filterContainer: { paddingHorizontal: 12, marginBottom: 10, gap: 6 },
  segment: { flex: 1 },
  customDateRow: { flexDirection: 'row', paddingHorizontal: 12, marginBottom: 10, justifyContent: 'center' },
  
  chartCard: { marginHorizontal: 12, marginBottom: 12, backgroundColor: "#fff" },
  chartRow: { flexDirection: 'row', alignItems: 'center' },
  chartLeft: { flex: 0.45, alignItems: 'center', justifyContent: 'center' },
  
  legendRight: { flex: 0.55, paddingLeft: 8 },
  legendRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#f0f0f0' },
  legendColorBox: { width: 10, height: 10, borderRadius: 5 },
  
  noDataText: { color: "#999", fontStyle: "italic", textAlign: 'center', marginVertical: 10 },
  
  listCard: { marginHorizontal: 12, marginBottom: 12, backgroundColor: "#fff", overflow: 'hidden' },
  transactionIconBox: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginRight: 10, alignSelf: 'center' },
  transactionAmount: { alignSelf: "center", fontWeight: "bold", fontSize: 13, marginRight: 2 },
  denseIcon: { margin: 0 }, 
  
  editLayoutBtn: { marginHorizontal: 16, marginVertical: 20 },
  bottomPadding: { height: 70 },
  fab: {color: "#fff", position: "absolute", margin: 16, right: 0, bottom: 0, backgroundColor: "#6200ee" },

  // Edit Layout Modal Styles
  editLayoutModal: { backgroundColor: '#fff', margin: 20, padding: 20, borderRadius: 24 },
  editLayoutHeader: { marginBottom: 16, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: '#f0f0f0' },
  editRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, backgroundColor: '#fff', borderRadius: 8 },
  dragHandle: { paddingRight: 16, paddingLeft: 4, justifyContent: 'center' },

  breakdownModal: { backgroundColor: '#fff', margin: 20, padding: 24, borderRadius: 24 },
  modalTitle: { color: '#333', fontWeight: 'bold', marginBottom: 16 },
  txModal: { backgroundColor: '#f8f9fa', borderRadius: 24, marginHorizontal: 20, overflow: 'hidden' },
});