// src/screens/DashboardScreen.tsx
import React, { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { View, StyleSheet, ScrollView, Alert, RefreshControl, Image, TouchableOpacity, Dimensions, Modal, Pressable, BackHandler, ToastAndroid, Platform } from "react-native";
import { Text, Card, FAB, Button, List, Divider, IconButton, Switch, Chip, ActivityIndicator } from "react-native-paper";
import { useFocusEffect } from "@react-navigation/native";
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
type WidgetId = 'PENDING' | 'BALANCES' | 'ACTIONS' | 'IOUS' | 'PERIOD_BALANCES' | 'LEDGER';

interface WidgetConfig {
    id: WidgetId;
    title: string;
    visible: boolean;
}

const DEFAULT_LAYOUT: WidgetConfig[] = [
    { id: 'PENDING', title: 'Pending Approvals', visible: true },
    { id: 'BALANCES', title: 'Account Balances', visible: true },
    { id: 'ACTIONS', title: 'Quick Actions', visible: true },
    { id: 'IOUS', title: 'Active IOUs', visible: true },
    { id: 'PERIOD_BALANCES', title: 'Period Balances', visible: true },
    { id: 'LEDGER', title: 'Recent Transactions', visible: true },
];

export default function DashboardScreen({ navigation }: any) {
  const [isLoading, setIsLoading] = useState(true);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<PendingApproval[]>([]);

  const [layout, setLayout] = useState<WidgetConfig[]>(DEFAULT_LAYOUT);
  const [isEditingLayout, setIsEditingLayout] = useState(false);

  const [isFilterModalVisible, setIsFilterModalVisible] = useState(false);
  const [accountFilter, setAccountFilter] = useState<AccountFilter>("ALL");
  
  const [timeFilter, setTimeFilter] = useState<TimeFilter>("MONTH");
  const [selectedDate, setSelectedDate] = useState(new Date()); 
  
  const [customStart, setCustomStart] = useState(new Date());
  const [customEnd, setCustomEnd] = useState(new Date());
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);

  const [refreshing, setRefreshing] = useState(false);
  const [balanceBreakdownType, setBalanceBreakdownType] = useState<'BANK' | 'CASH' | null>(null);

  const [selectedTxDetails, setSelectedTxDetails] = useState<Transaction | null>(null);
  const [isTxDialogVisible, setIsTxDialogVisible] = useState(false);
  const [animatingTx, setAnimatingTx] = useState<Transaction | null>(null); 
  const [isFullScreenImageVisible, setIsFullScreenImageVisible] = useState(false);
  
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const backPressCountRef = useRef(0);
  
  const isMounted = useRef(true);
  const timeoutRefs = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
      isMounted.current = true;
      return () => {
          isMounted.current = false;
          timeoutRefs.current.forEach(clearTimeout);
      };
  }, []);

  useFocusEffect(
    useCallback(() => {
      const onBackPress = () => {
        if (backPressCountRef.current === 1) {
          BackHandler.exitApp();
          return true;
        }
        backPressCountRef.current = 1;
        if (Platform.OS === 'android') ToastAndroid.show('Press back again to exit CleverCash', ToastAndroid.SHORT);
        
        const resetBackPress = setTimeout(() => { 
            if (isMounted.current) backPressCountRef.current = 0; 
        }, 2000);
        timeoutRefs.current.push(resetBackPress);
        
        return true; 
      };
      const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => subscription.remove();
    }, [])
  );

  useEffect(() => {
      if (timeFilter !== 'CUSTOM' && isMounted.current) setSelectedDate(new Date());
  }, [timeFilter]);

  useEffect(() => {
      const loadLayout = async () => {
          try {
              const savedLayout = await AsyncStorage.getItem('@dashboard_layout');
              if (savedLayout && isMounted.current) {
                  const filtered = JSON.parse(savedLayout).filter((w: any) => w.id !== 'CHART');
                  if (!filtered.find((w: any) => w.id === 'ACTIONS')) {
                      filtered.splice(2, 0, { id: 'ACTIONS', title: 'Quick Actions', visible: true });
                  }
                  if (!filtered.find((w: any) => w.id === 'PERIOD_BALANCES')) {
                      const ledgerIdx = filtered.findIndex((w: any) => w.id === 'LEDGER');
                      filtered.splice(ledgerIdx !== -1 ? ledgerIdx : filtered.length, 0, { id: 'PERIOD_BALANCES', title: 'Period Balances', visible: true });
                  }
                  setLayout(filtered);
              }
          } catch (e) {
              if (isMounted.current) console.error("Failed to load layout", e);
          }
      };
      loadLayout();
  }, []);

  useEffect(() => {
      AsyncStorage.setItem('@dashboard_layout', JSON.stringify(layout));
  }, [layout]);

  const shiftPeriod = useCallback((direction: number) => {
      setSelectedDate(prev => {
          const newDate = new Date(prev);
          if (timeFilter === 'DAY') newDate.setDate(newDate.getDate() + direction);
          else if (timeFilter === 'WEEK') newDate.setDate(newDate.getDate() + (direction * 7));
          else if (timeFilter === 'MONTH') newDate.setMonth(newDate.getMonth() + direction);
          return newDate;
      });
  }, [timeFilter]);

  const formatDate = useCallback((dateString: string) => {
    const d = new Date(dateString);
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }, []);

  const loadDashboardData = useCallback(async () => {
    try {
        await processScheduledPayments();
        if (!isMounted.current) return;
        
        const [fetchedPending, fetchedAccounts, fetchedTransactions, fetchedCategories] = await Promise.all([
            getPendingApprovals(), getAccounts(), getAllTransactions(), getCategories()
        ]);
        
        if (isMounted.current) {
            setPendingApprovals(fetchedPending);
            setAccounts(fetchedAccounts);
            setTransactions(fetchedTransactions);
            setCategories(fetchedCategories);
        }
    } catch (error) {
        if (isMounted.current) console.error("Dashboard Load Error:", error);
    } finally {
        if (isMounted.current) setIsLoading(false);
    }
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadDashboardData();
    if (isMounted.current) setRefreshing(false);
  }, [loadDashboardData]);

  useFocusEffect(
    useCallback(() => {
      if (isMounted.current) {
          if (timeFilter !== 'CUSTOM') {
              setSelectedDate(new Date()); 
          }
          loadDashboardData();
      }
    }, [loadDashboardData, timeFilter])
  );

  const handleApprove = async (id: number) => {
      try {
          await approvePendingPayment(id);
          posthog?.capture('scheduled_payment_approved');
          if (isMounted.current) await loadDashboardData();
      } catch (error) {
          if (isMounted.current) Alert.alert("Error", "Could not approve payment.");
      }
  };

  const handleReject = async (id: number) => {
      Alert.alert("Skip Payment", "Are you sure you want to skip?", [
          { text: "Cancel", style: "cancel" },
          { text: "Skip", style: "destructive", onPress: async () => {
              try {
                  await rejectPendingPayment(id);
                  posthog?.capture('scheduled_payment_rejected');
                  if (isMounted.current) await loadDashboardData();
              } catch (error) {
                  if (isMounted.current) Alert.alert("Error", "Could not reject payment.");
              }
          }}
      ]);
  };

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

  const { minDate, maxDate } = useMemo(() => {
      const now = new Date();
      if (transactions.length === 0) return { minDate: now, maxDate: now };

      let earliest = new Date(transactions[0].date);
      let latest = new Date(transactions[0].date);

      transactions.forEach(t => {
          const d = new Date(t.date);
          if (d < earliest) earliest = d;
          if (d > latest) latest = d;
      });

      if (latest < now) latest = now;
      return { minDate: earliest, maxDate: latest };
  }, [transactions]);

  const isPrevDisabled = useMemo(() => {
      const minD = new Date(minDate); minD.setHours(0,0,0,0);
      if (timeFilter === 'DAY') {
          const startOfDay = new Date(selectedDate); startOfDay.setHours(0,0,0,0);
          return startOfDay <= minD;
      } else if (timeFilter === 'WEEK') {
          const startOfWeek = new Date(selectedDate.getTime() - 6 * 24 * 60 * 60 * 1000); startOfWeek.setHours(0,0,0,0);
          return startOfWeek <= minD;
      } else if (timeFilter === 'MONTH') {
          return selectedDate.getFullYear() < minDate.getFullYear() || 
                (selectedDate.getFullYear() === minDate.getFullYear() && selectedDate.getMonth() <= minDate.getMonth());
      }
      return false;
  }, [timeFilter, selectedDate, minDate]);

  const isNextDisabled = useMemo(() => {
      const maxD = new Date(maxDate); maxD.setHours(23,59,59,999);
      if (timeFilter === 'DAY') {
          const startOfDay = new Date(selectedDate); startOfDay.setHours(0,0,0,0);
          return startOfDay >= maxD; 
      } else if (timeFilter === 'WEEK') {
          const endOfWeek = new Date(selectedDate); endOfWeek.setHours(23,59,59,999);
          return endOfWeek >= maxD;
      } else if (timeFilter === 'MONTH') {
          return selectedDate.getFullYear() > maxDate.getFullYear() || 
                (selectedDate.getFullYear() === maxDate.getFullYear() && selectedDate.getMonth() >= maxDate.getMonth());
      }
      return false;
  }, [timeFilter, selectedDate, maxDate]);

  const getPeriodLabel = useCallback(() => {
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

  const { openingBalance, closingBalance } = useMemo(() => {
      let currentFilterBal = 0;
      accounts.forEach(a => {
          if (accountFilter === 'ALL' || a.type === accountFilter) currentFilterBal += a.balance;
      });

      let startOfPeriod = new Date();
      let endOfPeriod = new Date();
      
      if (timeFilter === 'DAY') {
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

      let futureImpact = 0;
      let periodImpact = 0;
      
      transactions.forEach(t => {
          const tDate = new Date(t.date);
          let affectedBalance = 0;
          const isFromFiltered = accountFilter === 'ALL' || accounts.find(a => a.id === t.account_id)?.type === accountFilter;
          const isToFiltered = t.to_account_id ? (accountFilter === 'ALL' || accounts.find(a => a.id === t.to_account_id)?.type === accountFilter) : false;

          if (t.type === 'INCOME' && isFromFiltered) affectedBalance += t.amount;
          if (t.type === 'EXPENSE' && isFromFiltered) affectedBalance -= t.amount;
          if (t.type === 'TRANSFER') {
              if (isFromFiltered && !isToFiltered) affectedBalance -= t.amount; 
              if (!isFromFiltered && isToFiltered) affectedBalance += t.amount; 
          }

          if (tDate > endOfPeriod) {
              futureImpact += affectedBalance;
          } else if (tDate >= startOfPeriod && tDate <= endOfPeriod) {
              periodImpact += affectedBalance;
          }
      });

      const closingBal = currentFilterBal - futureImpact;
      const openingBal = closingBal - periodImpact; 

      return { openingBalance: openingBal, closingBalance: closingBal };
  }, [accounts, transactions, timeFilter, selectedDate, customStart, customEnd, accountFilter]);

  const filteredTransactions = useMemo(() => {
    return transactions.filter((t) => {
      const tDate = new Date(t.date);
      if (accountFilter !== "ALL") {
        const account = accounts.find((a) => a.id === t.account_id);
        if (!account || account.type !== accountFilter) return false;
      }

      if (timeFilter === "DAY") {
          return tDate.getFullYear() === selectedDate.getFullYear() &&
                 tDate.getMonth() === selectedDate.getMonth() &&
                 tDate.getDate() === selectedDate.getDate();
                 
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
  }, [transactions, accounts, timeFilter, accountFilter, customStart, customEnd, selectedDate]);

  const handleDeleteTransaction = (id: number) => {
    Alert.alert("Delete", "Are you sure?", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
          try {
              await deleteTransaction(id);
              if (isMounted.current) {
                  setIsTxDialogVisible(false);
                  await loadDashboardData();
              }
          } catch (error) {
              if (isMounted.current) Alert.alert('Error', 'Failed to delete transaction.');
          }
      }}
    ]);
  };

  const modalData = useMemo(() => {
      if (!animatingTx) return null;
      const activeCategory = animatingTx.category_id ? categories.find(c => c.id === animatingTx.category_id) : null;
      return {
          headerBgColor: animatingTx.type === 'TRANSFER' ? '#ede7f6' : (activeCategory?.color ? activeCategory.color + '15' : '#f5f5f5'),
          iconName: animatingTx.type === 'TRANSFER' ? 'swap-horizontal' : (activeCategory?.icon || 'receipt'),
          primaryColor: animatingTx.type === 'TRANSFER' ? '#6200ee' : (activeCategory?.color || (animatingTx.type === 'EXPENSE' ? '#ff3b30' : '#34c759')),
          activeCategoryName: activeCategory?.name || 'Uncategorized',
          fromAccount: accounts.find(a => a.id === animatingTx.account_id)?.name || 'Unknown',
          toAccount: accounts.find(a => a.id === animatingTx.to_account_id)?.name || 'Unknown'
      };
  }, [animatingTx, categories, accounts]);

  if (isLoading) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#6200ee" />
      </View>
    );
  }

  const renderPending = () => {
      if (pendingApprovals.length === 0) return null;
      return (
        <Card style={styles.inboxCard} key="PENDING">
            <View style={styles.inboxHeaderRow}>
                <MaterialCommunityIcons name="bell-ring" size={16} color="#ff3b30" />
                <Text variant="labelMedium" style={styles.inboxTitle}>
                    {pendingApprovals.length} Scheduled Payment{pendingApprovals.length > 1 ? 's' : ''}
                </Text>
            </View>
            {pendingApprovals.map((pending, index) => (
                <View key={pending.id} style={{ marginTop: 8 }}>
                    <View style={styles.pendingItemRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.pendingItemTitle}>{pending.title}</Text>
                            <Text style={styles.pendingItemDesc}>Due: {formatDate(pending.due_date)}</Text>
                        </View>
                        <Text style={[styles.pendingItemAmount, { color: pending.type === 'EXPENSE' ? '#ff3b30' : '#34c759' }]}>
                            ₹{pending.amount.toFixed(0)}
                        </Text>
                    </View>
                    <View style={styles.pendingActionRow}>
                        <Button mode="text" compact textColor="#ff3b30" onPress={() => handleReject(pending.id)}>Skip</Button>
                        <Button mode="contained" compact buttonColor="#333" onPress={() => handleApprove(pending.id)} style={{ borderRadius: 8 }}>Approve</Button>
                    </View>
                    {index < pendingApprovals.length - 1 && <Divider style={{ marginTop: 8 }} />}
                </View>
            ))}
        </Card>
      );
  };

  const renderBalances = () => (
      <View style={styles.balanceRow} key="BALANCES">
          <TouchableOpacity activeOpacity={0.8} style={styles.balanceCardWrapper} onPress={() => setBalanceBreakdownType('BANK')}>
              <View style={[styles.balanceCardInner, { backgroundColor: '#1C1C1E' }]}>
                  <View style={styles.balanceHeader}>
                      <MaterialCommunityIcons name="bank" size={16} color="rgba(255,255,255,0.7)" />
                      <Text variant="labelSmall" style={styles.balanceLabel}>BANK</Text>
                  </View>
                  <Text variant="titleLarge" style={styles.balanceAmount} numberOfLines={1} adjustsFontSizeToFit>₹{bankBalance.toFixed(0)}</Text>
              </View>
          </TouchableOpacity>
          
          <TouchableOpacity activeOpacity={0.8} style={styles.balanceCardWrapper} onPress={() => setBalanceBreakdownType('CASH')}>
              <View style={[styles.balanceCardInner, { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e0e0e0' }]}>
                  <View style={styles.balanceHeader}>
                      <MaterialCommunityIcons name="cash-multiple" size={16} color="#34c759" />
                      <Text variant="labelSmall" style={styles.balanceLabelDark}>CASH</Text>
                  </View>
                  <Text variant="titleLarge" style={styles.balanceAmountDark} numberOfLines={1} adjustsFontSizeToFit>₹{cashBalance.toFixed(0)}</Text>
              </View>
          </TouchableOpacity>
      </View>
  );

  const renderActions = () => (
      <View style={styles.actionButtonsRow} key="ACTIONS">
        <Button mode="outlined" compact icon="swap-horizontal" onPress={() => navigation.navigate('AddTransfer')} style={styles.actionBtnLine} textColor="#333" contentStyle={styles.actionBtnContent}>Transfer</Button>
        <Button mode="outlined" compact icon="wallet-plus" onPress={() => navigation.navigate('AddAccount')} style={styles.actionBtnLine} textColor="#333" contentStyle={styles.actionBtnContent}>Add Account</Button>
      </View>
  );

  const renderIOUs = () => {
      if (iouAccounts.length === 0) return null;
      return (
          <View style={{ marginBottom: 16 }} key="IOUS">
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
                {iouAccounts.map(iou => {
                    const theyOweYou = iou.balance > 0;
                    return (
                        <View key={iou.id} style={styles.iouPill}>
                            <MaterialCommunityIcons name={theyOweYou ? "arrow-bottom-left" : "arrow-top-right"} size={16} color={theyOweYou ? "#34c759" : "#ff3b30"} />
                            <Text style={styles.iouPillText} numberOfLines={1}>{iou.name}</Text>
                            <Text style={[styles.iouPillAmount, { color: theyOweYou ? '#34c759' : '#ff3b30' }]}>
                                {theyOweYou ? '+' : ''}₹{iou.balance.toFixed(0)}
                            </Text>
                        </View>
                    );
                })}
            </ScrollView>
        </View>
      );
  };

  const renderLedger = () => {
      if (accounts.length === 0) return null;
      return (
          <View style={{ marginHorizontal: 12, marginBottom: 16 }} key="LEDGER">
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, paddingHorizontal: 4 }}>
                  <Text variant="labelSmall" style={styles.sectionTitleNoPad}>Recent Transactions <Text style={{color: '#6200ee'}}> [{timeFilter}]</Text></Text>
                  <TouchableOpacity onPress={() => setIsFilterModalVisible(true)} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#f0f0f0', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 }}>
                      <MaterialCommunityIcons name="filter-variant" size={14} color="#333" />
                      <Text style={{ fontSize: 11, color: '#333', fontWeight: 'bold', marginLeft: 4 }}>Filters</Text>
                  </TouchableOpacity>
              </View>

              <Card style={styles.ledgerCard}>
                  {filteredTransactions.length === 0 ? (
                    <View style={{ padding: 24, alignItems: 'center' }}>
                        <MaterialCommunityIcons name="text-box-search-outline" size={32} color="#ccc" style={{ marginBottom: 8 }} />
                        <Text variant="labelMedium" style={styles.noDataText}>No transactions found for this period.</Text>
                    </View>
                  ) : (
                    filteredTransactions.map((t, index) => {
                      let catName = 'Uncategorized';
                      let iconName = 'help-circle-outline';
                      let iconColor = '#999999';
                      let bgColor = '#f8f8f8';

                      if (t.type === 'TRANSFER') {
                          catName = 'Transfer';
                          iconName = 'swap-horizontal';
                          iconColor = '#6200ee';
                          bgColor = '#f0e6ff';
                      } else if (t.category_id) {
                          const cat = categories.find(c => c.id === t.category_id);
                          if (cat) {
                              catName = cat.name;
                              iconName = cat.icon || 'folder';
                              iconColor = cat.color || '#6200ee';
                              bgColor = cat.color ? cat.color + '15' : '#f8f8f8'; 
                          }
                      }

                      return (
                        <View key={t.id}>
                          <List.Item
                            title={t.title}
                            onPress={() => { setSelectedTxDetails(t); setAnimatingTx(t); setIsTxDialogVisible(true); }}
                            titleStyle={styles.txTitle}
                            description={`${formatDate(t.date)} • ${catName}`}
                            descriptionStyle={styles.txDesc}
                            style={styles.txItem}
                            left={() => (
                              <View style={[styles.transactionIconBox, { backgroundColor: bgColor }]}>
                                  <MaterialCommunityIcons name={iconName as any} size={18} color={iconColor} />
                              </View>
                            )}
                            right={() => (
                              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <Text style={[styles.transactionAmount, { color: t.type === 'TRANSFER' ? '#333' : t.type === 'EXPENSE' ? '#ff3b30' : '#34c759' }]}>
                                    {t.type === 'EXPENSE' ? '-' : '+'}₹{t.amount.toFixed(0)}
                                </Text>
                            </View>
                            )}
                          />
                          {index < filteredTransactions.length - 1 && <Divider style={{ marginLeft: 56, backgroundColor: '#f0f0f0' }} />}
                        </View>
                      );
                    })
                  )}
              </Card>
          </View>
      );
  };

  return (
    <View style={styles.container}>
      <ScrollView 
        showsVerticalScrollIndicator={false}
        refreshControl={ <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#6200ee']} /> }
      >
        
        <View style={styles.subHeaderArea}>
            <Text style={styles.subHeaderText}>Your Summary</Text>
            <TouchableOpacity activeOpacity={0.7} style={styles.editLayoutBtnSmall} onPress={() => setIsEditingLayout(true)}>
                <MaterialCommunityIcons name="tune-variant" size={14} color="#6200ee" />
                <Text style={styles.editLayoutText}>Edit Layout</Text>
            </TouchableOpacity>
        </View>

        {layout.filter(w => w.visible).map(widget => {
            switch(widget.id) {
                case 'PENDING': return renderPending();
                case 'BALANCES': return renderBalances();
                case 'ACTIONS': return renderActions();
                case 'IOUS': return renderIOUs();                
                case 'LEDGER': return renderLedger();
                default: return null;
            }
        })}

        {accounts.length === 0 && (
          <Card style={styles.emptyCard}>
            <View style={{ padding: 16, alignItems: 'center' }}>
              <MaterialCommunityIcons name="wallet-plus" size={32} color="#ddd" style={{ marginBottom: 8 }} />
              <Text variant="labelLarge" style={{ fontWeight: 'bold', color: '#333', marginBottom: 4 }}>No Accounts Yet</Text>
              <Text variant="bodySmall" style={{ textAlign: "center", color: "#666", marginBottom: 12 }}>Add your first account to start tracking.</Text>
              <Button mode="contained" buttonColor="#333" compact onPress={() => navigation.navigate('AddAccount')}>Add Account</Button>
            </View>
          </Card>
        )}

        <View style={styles.bottomPadding} />
      </ScrollView>
      
      <FAB icon="plus" color="#ffffff" style={styles.fab} onPress={() => navigation.navigate("AddTransaction")} />    
      
      {/* EDIT LAYOUT MODAL */}
      <Modal visible={isEditingLayout} animationType="fade" transparent={true} onRequestClose={() => setIsEditingLayout(false)}>
        <GestureHandlerRootView style={{ flex: 1 }}>
            <Pressable style={styles.modalBackdrop} onPress={() => setIsEditingLayout(false)} />
            <View style={styles.bottomSheetContainer}>
                <View style={styles.modalHandleBar} />
                <View style={styles.editLayoutHeader}>
                    <Text variant="titleMedium" style={{ fontWeight: 'bold' }}>Customize Layout</Text>
                    <Text variant="labelSmall" style={{ color: '#666', marginTop: 2 }}>Drag to reorder. Toggle to hide sections.</Text>
                </View>
                
                <View style={{ height: 320 }}>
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

      {/* BANK / CASH BREAKDOWN MODAL */}
      <Modal visible={balanceBreakdownType !== null} animationType="fade" transparent={true} onRequestClose={() => setBalanceBreakdownType(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setBalanceBreakdownType(null)} />
        <View style={styles.centerModalContainer}>
            <Text variant="titleMedium" style={styles.modalTitle}>
                {balanceBreakdownType === 'BANK' ? 'Bank Accounts' : 'Cash Accounts'}
            </Text>
            <ScrollView style={{ maxHeight: 300 }} showsVerticalScrollIndicator={false}>
              {accounts.filter((a) => a.type === balanceBreakdownType).map((acc) => (
                  <View key={acc.id} style={{ paddingVertical: 2 }}>
                    <List.Item
                      title={acc.name}
                      titleStyle={{ fontSize: 14, color: '#333', fontWeight: '500' }}
                      left={() => <View style={styles.modalIconBg}><MaterialCommunityIcons name={balanceBreakdownType === 'BANK' ? 'bank' : 'cash-multiple'} size={20} color="#333" /></View>}
                      right={() => <Text style={{ fontWeight: 'bold', alignSelf: 'center', fontSize: 16 }}>₹{acc.balance.toFixed(0)}</Text>}
                    />
                  </View>
                ))}
            </ScrollView>
            <Button mode="contained" buttonColor="#f0f0f0" textColor="#333" onPress={() => setBalanceBreakdownType(null)} style={{ marginTop: 12, borderRadius: 8 }}>Close</Button>
        </View>
      </Modal>

      {/* SMART FILTER MODAL */}
      <Modal visible={isFilterModalVisible} animationType="slide" transparent={true} onRequestClose={() => setIsFilterModalVisible(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setIsFilterModalVisible(false)} />
        <View style={styles.bottomSheetContainer}>
            <View style={styles.modalHandleBar} />
            <Text variant="titleMedium" style={{ fontWeight: 'bold', marginBottom: 16 }}>Transaction Filters</Text>
            
            <Text variant="labelMedium" style={{ color: '#888', marginBottom: 8 }}>ACCOUNT TYPE</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 20 }}>
                {['ALL', 'BANK', 'CASH'].map((type) => (
                    <Chip key={type} selected={accountFilter === type} onPress={() => setAccountFilter(type as AccountFilter)}
                        style={[styles.filterChip, accountFilter === type && { backgroundColor: '#6200ee' }]}
                        textStyle={[styles.filterChipText, accountFilter === type && { color: '#fff' }]}>
                        {type.charAt(0) + type.slice(1).toLowerCase()}
                    </Chip>
                ))}
            </View>

            <Text variant="labelMedium" style={{ color: '#888', marginBottom: 8 }}>TIME PERIOD</Text>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
                {['DAY', 'WEEK', 'MONTH', 'CUSTOM'].map((type) => (
                    <Chip key={type} selected={timeFilter === type} onPress={() => setTimeFilter(type as TimeFilter)}
                        style={[styles.filterChip, timeFilter === type && { backgroundColor: '#6200ee' }]}
                        textStyle={[styles.filterChipText, timeFilter === type && { color: '#fff' }]}>
                        {type.charAt(0) + type.slice(1).toLowerCase()}
                    </Chip>
                ))}
            </View>

            {['DAY', 'WEEK', 'MONTH'].includes(timeFilter) && (
                <View style={styles.dateControlRow}>
                    <IconButton 
                        icon="chevron-left" size={20} iconColor={isPrevDisabled ? "#ccc" : "#333"} disabled={isPrevDisabled}
                        onPress={() => shiftPeriod(-1)} style={{ margin: 0 }}
                    />
                    <Text variant="labelLarge" style={{ fontWeight: 'bold', width: 150, textAlign: 'center', color: '#333' }} numberOfLines={1} adjustsFontSizeToFit>
                        {getPeriodLabel()}
                    </Text>
                    <IconButton 
                        icon="chevron-right" size={20} iconColor={isNextDisabled ? "#ccc" : "#333"} disabled={isNextDisabled}
                        onPress={() => shiftPeriod(1)} style={{ margin: 0 }}
                    />
                </View>
            )}

            {timeFilter === 'CUSTOM' && (
              <View style={styles.customDateRow}>
                <Button mode="outlined" compact onPress={() => setShowStartPicker(true)} textColor="#333" style={{ flex: 1, borderColor: '#ccc' }}>{formatDate(customStart.toISOString())}</Button>
                <Text style={{alignSelf: 'center', marginHorizontal: 8, color: '#888'}}>to</Text>
                <Button mode="outlined" compact onPress={() => setShowEndPicker(true)} textColor="#333" style={{ flex: 1, borderColor: '#ccc' }}>{formatDate(customEnd.toISOString())}</Button>
              </View>
            )}

            <Button mode="contained" buttonColor="#333" style={{ marginTop: 12, borderRadius: 8 }} onPress={() => setIsFilterModalVisible(false)}>
                Apply Filters
            </Button>
        </View>
      </Modal>

      {/* TRANSACTION DETAILS MODAL */}
      <Modal visible={isTxDialogVisible} animationType="fade" transparent={true} onRequestClose={() => setIsTxDialogVisible(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setIsTxDialogVisible(false)} />
        <View style={styles.centerModalContainer}>
            <View style={{ backgroundColor: modalData?.headerBgColor, padding: 24, alignItems: 'center', borderTopLeftRadius: 20, borderTopRightRadius: 20, marginHorizontal: -20, marginTop: -20, marginBottom: 16 }}>
                <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center', marginBottom: 12, borderWidth: 1, borderColor: '#eee' }}>
                    <MaterialCommunityIcons name={modalData?.iconName as any} size={24} color={modalData?.primaryColor} />
                </View>
                <Text variant="titleSmall" style={{ color: '#555', marginBottom: 4, textAlign: 'center' }}>
                    {animatingTx?.title}
                </Text>
                <Text variant="headlineMedium" style={{ color: modalData?.primaryColor, fontWeight: '900' }}>
                    {animatingTx?.type === 'EXPENSE' ? '-' : animatingTx?.type === 'INCOME' ? '+' : ''}₹{animatingTx?.amount?.toFixed(2) || '0.00'}
                </Text>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 300 }}>
                <View style={{ gap: 12 }}>
                    <View style={styles.txDetailRow}>
                        <Text variant="labelSmall" style={styles.txDetailLabel}>Date & Time</Text>
                        <Text variant="bodySmall" style={styles.txDetailValue}>{animatingTx ? formatDate(animatingTx.date) : ''}</Text>
                    </View>
                    <Divider />
                    
                    {animatingTx?.type !== 'TRANSFER' && (
                        <>
                            <View style={styles.txDetailRow}>
                                <Text variant="labelSmall" style={styles.txDetailLabel}>Category</Text>
                                <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: modalData?.headerBgColor, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 }}>
                                    <Text variant="labelSmall" style={{ fontWeight: 'bold', color: modalData?.primaryColor }}>
                                        {modalData?.activeCategoryName}
                                    </Text>
                                </View>
                            </View>
                            <Divider />
                        </>
                    )}

                    <View style={styles.txDetailRow}>
                        <Text variant="labelSmall" style={styles.txDetailLabel}>
                            {animatingTx?.type === 'TRANSFER' ? 'From' : 'Account'}
                        </Text>
                        <Text variant="bodySmall" style={styles.txDetailValue}>{modalData?.fromAccount}</Text>
                    </View>
                    
                    {animatingTx?.type === 'TRANSFER' && animatingTx?.to_account_id && (
                        <>
                            <Divider />
                            <View style={styles.txDetailRow}>
                                <Text variant="labelSmall" style={styles.txDetailLabel}>To</Text>
                                <Text variant="bodySmall" style={styles.txDetailValue}>{modalData?.toAccount}</Text>
                            </View>
                        </>
                    )}
                    
                    {animatingTx?.notes && animatingTx.notes.trim() !== '' && (
                        <>
                            <Divider />
                            <View>
                                <Text variant="labelSmall" style={[styles.txDetailLabel, {marginBottom: 4}]}>Notes</Text>
                                <Text variant="bodyMedium" style={{ color: '#333', fontStyle: 'italic' }}>"{animatingTx.notes}"</Text>
                            </View>
                        </>
                    )}
                </View>

                {animatingTx?.image_uri && animatingTx.image_uri.trim() !== '' && (
                    <TouchableOpacity 
                        activeOpacity={0.8} 
                        style={{ marginTop: 16, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: '#eee' }}
                        onPress={() => setIsFullScreenImageVisible(true)}
                    >
                        <Image source={{ uri: animatingTx.image_uri }} style={{ width: '100%', height: 160, backgroundColor: '#f0f0f0' }} resizeMode="cover" />
                    </TouchableOpacity>
                )}
            </ScrollView>

            <View style={{ flexDirection: 'row', marginTop: 16 }}>
                <IconButton icon="trash-can-outline" iconColor="#ff3b30" size={20} style={{ backgroundColor: '#ffebee', borderRadius: 8, margin: 0, marginRight: 12 }} onPress={() => handleDeleteTransaction(animatingTx!.id)} />
                <Button mode="contained" buttonColor="#333" compact style={{ flex: 1, borderRadius: 8 }} onPress={() => {
                        setIsTxDialogVisible(false);
                        const navDelay = setTimeout(() => {
                            if (isMounted.current) {
                                if (animatingTx?.type === 'TRANSFER') navigation.navigate('AddTransfer', { transferToEdit: animatingTx });
                                else navigation.navigate('AddTransaction', { transactionToEdit: animatingTx });
                            }
                        }, 50); 
                        timeoutRefs.current.push(navDelay);
                    }}>
                    Edit Transaction
                </Button>
            </View>
        </View>
      </Modal>

      {showStartPicker && ( 
          <DateTimePicker 
              value={customStart} mode="date" display="default" 
              onValueChange={(event: any, date?: Date) => { setShowStartPicker(false); if (date) setCustomStart(date); }} 
              onDismiss={() => setShowStartPicker(false)} 
          /> 
      )}
      {showEndPicker && ( 
          <DateTimePicker 
              value={customEnd} mode="date" display="default" 
              onValueChange={(event: any, date?: Date) => { setShowEndPicker(false); if (date) setCustomEnd(date); }} 
              onDismiss={() => setShowEndPicker(false)} 
          /> 
      )}

      {/* FULL SCREEN IMAGE MODAL */}
      <Modal visible={isFullScreenImageVisible} transparent={true} animationType="fade" onRequestClose={() => setIsFullScreenImageVisible(false)}>
          <View style={styles.fullScreenModalBackground}>
              <TouchableOpacity style={styles.closeModalArea} onPress={() => setIsFullScreenImageVisible(false)} />
              {animatingTx?.image_uri && (
                  <Image source={{ uri: animatingTx.image_uri }} style={styles.fullScreenImage} resizeMode="contain" />
              )}
              <IconButton 
                  icon="close" iconColor="#fff" size={30} 
                  style={styles.closeModalButton} 
                  onPress={() => setIsFullScreenImageVisible(false)} 
              />
          </View>
      </Modal>
      
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f8f9fa" },

  subHeaderArea: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12 },
  subHeaderText: { color: '#888', fontWeight: 'bold', fontSize: 12, textTransform: 'uppercase', letterSpacing: 1 },
  editLayoutBtnSmall: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f0e6ff', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12 },
  editLayoutText: { marginLeft: 4, color: '#6200ee', fontWeight: 'bold', fontSize: 12 },

  sectionTitleNoPad: { marginBottom: 0, color: '#888', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: 0.5 },
  
  inboxCard: { marginHorizontal: 12, marginBottom: 16, backgroundColor: '#fff', borderRadius: 12, elevation: 1, padding: 12, borderWidth: 1, borderColor: '#ffebee' },
  inboxHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  inboxTitle: { color: '#ff3b30', fontWeight: 'bold' },
  pendingItemRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  pendingItemTitle: { fontSize: 14, fontWeight: '700', color: '#333' },
  pendingItemDesc: { fontSize: 12, color: '#888', marginTop: 2 },
  pendingItemAmount: { fontSize: 16, fontWeight: '900' },
  pendingActionRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },

  balanceRow: { flexDirection: "row", paddingHorizontal: 12, marginBottom: 16, gap: 10 },
  balanceCardWrapper: { flex: 1 },
  balanceCardInner: { borderRadius: 16, padding: 16, minHeight: 80, justifyContent: 'space-between', elevation: 1 },
  balanceHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  balanceLabel: { color: "rgba(255,255,255,0.7)", fontWeight: 'bold', letterSpacing: 0.5 },
  balanceAmount: { color: "#fff", fontWeight: "900", marginTop: 4 },
  balanceLabelDark: { color: "#888", fontWeight: 'bold', letterSpacing: 0.5 },
  balanceAmountDark: { color: "#111", fontWeight: "900", marginTop: 4 },
  
  actionButtonsRow: { flexDirection: 'row', paddingHorizontal: 12, marginBottom: 16, gap: 10 },
  actionBtnLine: { flex: 1, borderRadius: 12, borderColor: '#e0e0e0', backgroundColor: '#fff' },
  actionBtnContent: { height: 38 },

  iouPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, borderWidth: 1, borderColor: '#eee' },
  iouPillText: { marginLeft: 6, fontSize: 13, fontWeight: '600', color: '#333' },
  iouPillAmount: { marginLeft: 6, fontSize: 13, fontWeight: '900' },

  emptyCard: { marginHorizontal: 12, marginTop: 12, borderRadius: 16, backgroundColor: '#fff', elevation: 1 },
  
  noDataText: { color: "#999", textAlign: 'center' },
  
  ledgerCard: { backgroundColor: "#fff", borderRadius: 16, elevation: 1, paddingVertical: 4, marginTop: 8 },
  txItem: { paddingVertical: 6, paddingHorizontal: 12 },
  txTitle: { fontSize: 14, fontWeight: '700', color: '#333', marginBottom: 2 },
  txDesc: { fontSize: 11, color: '#888' },
  transactionIconBox: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginRight: 10, alignSelf: 'center' },
  transactionAmount: { alignSelf: "center", fontWeight: "900", fontSize: 14 },
  
  bottomPadding: { height: 90 },
  fab: { position: "absolute", margin: 16, right: 0, bottom: 0, backgroundColor: "#111", borderRadius: 12 },

  // --- NATIVE MODAL STYLES ---
  modalBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)' },
  centerModalContainer: { margin: 24, padding: 20, backgroundColor: '#fff', borderRadius: 20, elevation: 5, marginTop: 'auto', marginBottom: 'auto' },
  bottomSheetContainer: { marginTop: 'auto', backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, elevation: 5 },
  modalHandleBar: { width: 40, height: 4, backgroundColor: '#ddd', borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
  
  editLayoutHeader: { marginBottom: 16, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: '#f0f0f0' },
  editRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 8, marginBottom: 4 },
  dragHandle: { paddingRight: 12, paddingVertical: 4, justifyContent: 'center' },

  modalTitle: { color: '#111', fontWeight: '900', marginBottom: 16, textAlign: 'center' },
  modalIconBg: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#f0f0f0', alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  
  filterChip: { backgroundColor: '#f0f0f0', borderRadius: 8 },
  filterChipText: { color: '#555', fontSize: 12, fontWeight: 'bold' },
  dateControlRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 20, backgroundColor: '#f9f9f9', borderRadius: 12, alignSelf: 'center', paddingHorizontal: 8 },
  customDateRow: { flexDirection: 'row', marginBottom: 20, justifyContent: 'center' },

  txDetailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  txDetailLabel: { color: '#888', fontWeight: '500' },
  txDetailValue: { fontWeight: '700', color: '#111' },

  // --- FULL SCREEN MODAL STYLES ---
  fullScreenModalBackground: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.9)', justifyContent: 'center', alignItems: 'center' },
  fullScreenImage: { width: '100%', height: '80%' },
  closeModalArea: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  closeModalButton: { position: 'absolute', top: 40, right: 20, backgroundColor: 'rgba(255,255,255,0.2)' }
});