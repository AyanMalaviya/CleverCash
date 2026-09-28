// src/screens/DashboardScreen.tsx
import React, { useState, useCallback, useMemo } from "react";
// --- NEW: Imported RefreshControl ---
import { View, StyleSheet, ScrollView, Alert, RefreshControl, Image } from "react-native";
import { Text, Card, FAB, Button, List, Divider, SegmentedButtons, IconButton, Portal, Dialog } from "react-native-paper";
import { useFocusEffect } from "@react-navigation/native";
import { PieChart } from "react-native-gifted-charts";
import DateTimePicker from '@react-native-community/datetimepicker';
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

export default function DashboardScreen({ navigation }: any) {
  const { isDbReady } = useDatabase();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<PendingApproval[]>([]);

  const [timeFilter, setTimeFilter] = useState<TimeFilter>("MONTH");
  const [accountFilter, setAccountFilter] = useState<AccountFilter>("ALL");
  
  const [customStart, setCustomStart] = useState(new Date());
  const [customEnd, setCustomEnd] = useState(new Date());
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);

  const [refreshing, setRefreshing] = useState(false);

  const [balanceBreakdownType, setBalanceBreakdownType] = useState<'BANK' | 'CASH' | null>(null);

  const [selectedTxDetails, setSelectedTxDetails] = useState<Transaction | null>(null);
  
  const [selectedMonthDate, setSelectedMonthDate] = useState(new Date()); 
  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  
  const shiftMonth = (direction: number) => {
      const newDate = new Date(selectedMonthDate);
      newDate.setMonth(newDate.getMonth() + direction);
      setSelectedMonthDate(newDate);
  };

  const formatDate = (dateString: string) => {
    const d = new Date(dateString);
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  };

  const loadDashboardData = async () => {
    if (!isDbReady) return;
    try {
        await processScheduledPayments();
        
        const fetchedPending = await getPendingApprovals();
        const fetchedAccounts = await getAccounts();
        const fetchedTransactions = await getAllTransactions();
        const fetchedCategories = await getCategories();
        
        setPendingApprovals(fetchedPending);
        setAccounts(fetchedAccounts);
        setTransactions(fetchedTransactions);
        setCategories(fetchedCategories);
    } catch (error) {
        console.error("Dashboard Load Error:", error);
    }
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadDashboardData();
    setRefreshing(false);
  }, [isDbReady]);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      if (isActive) loadDashboardData();
      return () => { isActive = false; };
    }, [isDbReady])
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
      Alert.alert("Skip Payment", "Are you sure you want to skip this scheduled payment? It will not affect your balance.", [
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

  const cashBalance = accounts.filter((a) => a.type === "CASH").reduce((sum, a) => sum + a.balance, 0);
  const bankBalance = accounts.filter((a) => a.type === "BANK").reduce((sum, a) => sum + a.balance, 0);
  const iouAccounts = accounts.filter(a => a.type === 'IOU' && a.balance !== 0);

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
              posthog?.capture('ledger_transaction_deleted');
              await loadDashboardData();
          } catch (error) {
              Alert.alert('Error', 'Failed to delete transaction.');
          }
      }}
    ]);
  };

  return (
    <View style={styles.container}>
      <ScrollView 
        showsVerticalScrollIndicator={false}
        refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#6200ee']} />
        }
      >
        
        {/* PENDING APPROVALS INBOX UI */}
        {pendingApprovals.length > 0 && (
            <Card style={styles.inboxCard}>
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
        )}
        {/* END INBOX UI */}

        {/* COMPACT BALANCE ROW */}
        <View style={styles.balanceRow}>
          <Card 
            style={[styles.balanceCard, { backgroundColor: "#6200ee" }]} 
            onPress={() => setBalanceBreakdownType('BANK')}
          >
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
          
          {/* --- NEW: Added onPress to Cash Card --- */}
          <Card 
            style={[styles.balanceCard, { backgroundColor: "#03dac6" }]} 
            onPress={() => setBalanceBreakdownType('CASH')}
          >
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

        {/* --- NEW: DISCREET IOU / DEBT TRACKER --- */}
        {iouAccounts.length > 0 && (
            <View style={{ marginHorizontal: 12, marginBottom: 12 }}>
                <Text variant="labelSmall" style={{ color: '#888', marginBottom: 4, marginLeft: 4, textTransform: 'uppercase' }}>
                    Active IOUs
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                    {iouAccounts.map(iou => {
                        const theyOweYou = iou.balance > 0;
                        return (
                            <Card key={iou.id} style={{ backgroundColor: '#fff', borderRadius: 8, minWidth: 120 }}>
                                <View style={{ padding: 10, paddingVertical: 8, flexDirection: 'row', alignItems: 'center' }}>
                                    <MaterialCommunityIcons 
                                        name={theyOweYou ? "arrow-bottom-left" : "arrow-top-right"} 
                                        size={16} 
                                        color={theyOweYou ? "#34c759" : "#ff3b30"} 
                                        style={{ marginRight: 6 }} 
                                    />
                                    <View>
                                        <Text variant="bodySmall" style={{ color: '#555', fontWeight: '500' }} numberOfLines={1}>
                                            {iou.name}
                                        </Text>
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
        )}

        {/* SIDE-BY-SIDE ACTION BUTTONS */}
        <View style={styles.actionButtonsRow}>
            <Button mode="outlined" compact icon="swap-horizontal" onPress={() => navigation.navigate('AddTransfer')} style={styles.actionBtn}>
                Transfer
            </Button>
            <Button mode="text" compact icon="plus" onPress={() => navigation.navigate('AddAccount')} style={styles.actionBtn}>
                Add Account
            </Button>
        </View>

        {accounts.length === 0 ? (
          <Card style={styles.emptyCard}>
            <View style={styles.tightCardContent}>
              <Text variant="bodyMedium" style={styles.emptyText}>No accounts found. Add one to get started!</Text>
              <Button mode="contained" compact onPress={() => navigation.navigate('AddAccount')} style={styles.testBtn}>Add First Account</Button>
            </View>
          </Card>
        ) : (
          <>
            {/* ICON-ONLY FILTERS */}
            <View style={styles.filterContainer}>
              <SegmentedButtons
                value={accountFilter}
                onValueChange={(val) => setAccountFilter(val as AccountFilter)}
                buttons={[ 
                    { value: "ALL", icon: "wallet-outline" }, 
                    { value: "BANK", icon: "bank" }, 
                    { value: "CASH", icon: "cash-multiple" } 
                ]}
                style={styles.segment} density="small"
              />
              <SegmentedButtons
                  value={timeFilter}
                  onValueChange={(val) => setTimeFilter(val)}
                  buttons={[
                      { value: 'DAY', label: 'Today' },
                      { value: 'WEEK', label: 'Week' },
                      { value: 'MONTH', label: 'Month' },
                      { value: 'CUSTOM', label: 'Custom' }
                  ]}
                  style={ styles.segment }
                  density="small"
              />
            </View>

            {/* --- FIXED: Month & Year Selector UI --- */}
            {timeFilter === 'MONTH' && (() => {
                const isCurrentMonth = 
                    selectedMonthDate.getMonth() === new Date().getMonth() && 
                    selectedMonthDate.getFullYear() === new Date().getFullYear();

                return (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}>
                        {/* Left Arrow (Always allowed) */}
                        <IconButton icon="chevron-left" size={26} iconColor="#6200ee" onPress={() => shiftMonth(-1)} />
                        
                        <Text variant="titleMedium" style={{ minWidth: 140, textAlign: 'center', fontWeight: 'bold', color: '#333' }}>
                            {monthNames[selectedMonthDate.getMonth()]} {selectedMonthDate.getFullYear()}
                        </Text>
                        
                        {/* Right Arrow (Blocked if in the current month) */}
                        <IconButton 
                            icon="chevron-right" 
                            size={26} 
                            iconColor={isCurrentMonth ? "#ccc" : "#6200ee"}
                            disabled={isCurrentMonth}
                            onPress={() => shiftMonth(1)} 
                        />
                    </View>
                );
            })()}

            {timeFilter === 'CUSTOM' && (
              <View style={styles.customDateRow}>
                <Button mode="outlined" compact onPress={() => setShowStartPicker(true)} style={{flex: 1}}>
                  {formatDate(customStart.toISOString())}
                </Button>
                <Text style={{alignSelf: 'center', marginHorizontal: 8, fontSize: 12}}>to</Text>
                <Button mode="outlined" compact onPress={() => setShowEndPicker(true)} style={{flex: 1}}>
                  {formatDate(customEnd.toISOString())}
                </Button>
              </View>
            )}

            {showStartPicker && (
                <DateTimePicker value={customStart} mode="date" display="default" onValueChange={(e, date) => { setShowStartPicker(false); if (date) setCustomStart(date); }} />
            )}
            {showEndPicker && (
                <DateTimePicker value={customEnd} mode="date" display="default" onValueChange={(e, date) => { setShowEndPicker(false); if (date) setCustomEnd(date); }} />
            )}

            {/* COMPACT CHART */}
            <Card style={styles.chartCard}>
              <View style={styles.tightChartContent}>
                {categoryChartData.length > 0 ? (
                  <View style={styles.chartRow}>
                    <View style={styles.chartLeft}>
                        <PieChart data={categoryChartData} 
                        donut 
                        radius={55} 
                        innerRadius={35} 
                        showText={false} 
                        centerLabelComponent={() => {
                        const total = categoryChartData.reduce((sum, item) => sum + item.value, 0);
                            return (
                                <View style={{justifyContent: 'center', alignItems: 'center'}}>
                                    <Text style={{fontSize: 10, color: '#999'}}>Total</Text>
                                    <Text style={{fontSize: 12, fontWeight: 'bold', color: '#333'}}>
                                        ₹{total >= 1000 ? (total/1000).toFixed(1) + 'k' : total.toFixed(0)}
                                    </Text>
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
                                <Text variant="labelMedium" style={{ fontWeight: 'bold' }}>
                                    ₹{item.value.toFixed(0)}
                                </Text>
                            </View>
                        ))}
                    </View>
                  </View>
                ) : (
                  <Text variant="bodySmall" style={styles.noDataText}>No expenses to chart in this period.</Text>
                )}
              </View>
            </Card>
            
            {/* LEDGER LIST */}
            <Card style={styles.listCard}>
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
                        onPress={() => setSelectedTxDetails(t)}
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
                            <IconButton 
                              icon="pencil-outline" 
                              iconColor="#aaa" 
                              size={16} 
                              style={styles.denseIcon} 
                              onPress={() => {
                                  if (t.type === 'TRANSFER') {
                                      navigation.navigate('AddTransfer', { transferToEdit: t });
                                  } else {
                                      navigation.navigate('AddTransaction', { transactionToEdit: t });
                                  }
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
          </>
        )}
        <View style={styles.bottomPadding} />
      </ScrollView>
      
      <FAB icon="plus" color="#ffffff" style={styles.fab} onPress={() => navigation.navigate("AddTransaction")} />    
      <Portal>
        <Dialog 
          visible={balanceBreakdownType !== null} 
          onDismiss={() => setBalanceBreakdownType(null)}
          style={{ backgroundColor: '#fff' }}
        >
          <Dialog.Title style={{ color: '#333' }}>
            {balanceBreakdownType === 'BANK' ? 'Bank Accounts' : 'Cash Accounts'}
          </Dialog.Title>
          <Dialog.Content>
            <ScrollView style={{ maxHeight: 300 }} showsVerticalScrollIndicator={false}>
              {accounts
                .filter((a) => a.type === balanceBreakdownType)
                .map((acc) => (
                  <View key={acc.id}>
                    <List.Item
                      title={acc.name}
                      titleStyle={{ fontSize: 16, color: '#333' }}
                      left={(props) => (
                        <List.Icon 
                            {...props} 
                            icon={balanceBreakdownType === 'BANK' ? 'bank-outline' : 'wallet-outline'} 
                            color={balanceBreakdownType === 'BANK' ? '#6200ee' : '#03dac6'} 
                        />
                      )}
                      right={() => (
                        <Text style={{ fontWeight: 'bold', alignSelf: 'center', fontSize: 16 }}>
                          ₹{acc.balance.toFixed(0)}
                        </Text>
                      )}
                    />
                    <Divider />
                  </View>
                ))}
                
                {/* Fallback if they click a card but have zero accounts of that type */}
                {accounts.filter((a) => a.type === balanceBreakdownType).length === 0 && (
                    <Text style={{ textAlign: 'center', color: '#999', marginTop: 20 }}>
                        No accounts found.
                    </Text>
                )}
            </ScrollView>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setBalanceBreakdownType(null)} textColor="#6200ee">Close</Button>
          </Dialog.Actions>
        </Dialog>
        {/* --- UPGRADED: Transaction Details Dialog --- */}
        <Dialog visible={!!selectedTxDetails} onDismiss={() => setSelectedTxDetails(null)} style={{ backgroundColor: '#fff', borderRadius: 12 }}>
            <Dialog.Title style={{ fontWeight: 'bold', color: '#333' }}>Transaction Details</Dialog.Title>
            <Dialog.Content>
                <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 450 }}>
                    
                    {/* Amount & Title Header */}
                    <View style={{ alignItems: 'center', marginBottom: 16 }}>
                        <Text variant="titleLarge" style={{ fontWeight: 'bold', color: '#555', textAlign: 'center' }}>
                            {selectedTxDetails?.title}
                        </Text>
                        <Text variant="displaySmall" style={{ 
                            color: selectedTxDetails?.type === 'EXPENSE' ? '#ff3b30' : 
                                   selectedTxDetails?.type === 'TRANSFER' ? '#6200ee' : '#34c759', 
                            fontWeight: 'bold', 
                            marginTop: 4 
                        }}>
                            {selectedTxDetails?.type === 'EXPENSE' ? '-' : 
                             selectedTxDetails?.type === 'INCOME' ? '+' : ''}
                            ₹{selectedTxDetails?.amount.toFixed(2)}
                        </Text>
                        <View style={{ backgroundColor: '#f0f0f0', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, marginTop: 8 }}>
                            <Text variant="labelSmall" style={{ color: '#666', fontWeight: 'bold' }}>
                                {selectedTxDetails?.type}
                            </Text>
                        </View>
                    </View>
                    
                    <Divider style={{ marginBottom: 16 }} />
                    
                    {/* Information List */}
                    <View style={{ gap: 12 }}>
                        {/* Date */}
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <MaterialCommunityIcons name="calendar" size={20} color="#888" style={{ marginRight: 12, width: 24 }} />
                            <View>
                                <Text variant="labelMedium" style={{ color: '#888' }}>Date</Text>
                                <Text variant="bodyMedium" style={{ fontWeight: 'bold', color: '#333' }}>
                                    {selectedTxDetails ? formatDate(selectedTxDetails.date) : ''}
                                </Text>
                            </View>
                        </View>

                        {/* Category (If not a transfer) */}
                        {selectedTxDetails?.type !== 'TRANSFER' && (
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <MaterialCommunityIcons name="shape-outline" size={20} color="#888" style={{ marginRight: 12, width: 24 }} />
                                <View>
                                    <Text variant="labelMedium" style={{ color: '#888' }}>Category</Text>
                                    <Text variant="bodyMedium" style={{ fontWeight: 'bold', color: '#333' }}>
                                        {categories.find(c => c.id === selectedTxDetails?.category_id)?.name || 'Uncategorized'}
                                    </Text>
                                </View>
                            </View>
                        )}

                        {/* Primary Account (Source) */}
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <MaterialCommunityIcons name="wallet-outline" size={20} color="#888" style={{ marginRight: 12, width: 24 }} />
                            <View>
                                <Text variant="labelMedium" style={{ color: '#888' }}>
                                    {selectedTxDetails?.type === 'TRANSFER' ? 'From Account' : 'Account'}
                                </Text>
                                <Text variant="bodyMedium" style={{ fontWeight: 'bold', color: '#333' }}>
                                    {accounts.find(a => a.id === selectedTxDetails?.account_id)?.name || 'Unknown Account'}
                                </Text>
                            </View>
                        </View>

                        {/* Destination Account (Only for Transfers) */}
                        {selectedTxDetails?.type === 'TRANSFER' && selectedTxDetails?.to_account_id && (
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <MaterialCommunityIcons name="login-variant" size={20} color="#888" style={{ marginRight: 12, width: 24 }} />
                                <View>
                                    <Text variant="labelMedium" style={{ color: '#888' }}>To Account</Text>
                                    <Text variant="bodyMedium" style={{ fontWeight: 'bold', color: '#333' }}>
                                        {accounts.find(a => a.id === selectedTxDetails?.to_account_id)?.name || 'Unknown Account'}
                                    </Text>
                                </View>
                            </View>
                        )}
                    </View>

                    {/* Attached Bill Image */}
                    {selectedTxDetails?.image_uri && (
                        <View style={{ marginTop: 24 }}>
                            <Text variant="labelMedium" style={{ marginBottom: 8, color: '#666', fontWeight: 'bold' }}>Attached Receipt:</Text>
                            <Image 
                                source={{ uri: selectedTxDetails.image_uri }} 
                                style={{ width: '100%', height: 220, borderRadius: 12, backgroundColor: '#f9f9f9', borderWidth: 1, borderColor: '#eee' }} 
                                resizeMode="contain" 
                            />
                        </View>
                    )}
                </ScrollView>
            </Dialog.Content>
            <Dialog.Actions style={{ borderTopWidth: 1, borderTopColor: '#f0f0f0', paddingTop: 8 }}>
                <Button 
                    onPress={() => {
                        const tx = selectedTxDetails;
                        setSelectedTxDetails(null);
                        if (tx?.type === 'TRANSFER') {
                            navigation.navigate('AddTransfer', { transferToEdit: tx });
                        } else {
                            navigation.navigate('AddTransaction', { transactionToEdit: tx });
                        }
                    }} 
                    textColor="#6200ee"
                    icon="pencil"
                >
                    Edit
                </Button>
                <Button onPress={() => setSelectedTxDetails(null)} textColor="#ff3b30">Close</Button>
            </Dialog.Actions>
        </Dialog>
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

  balanceRow: { flexDirection: "row", padding: 12, paddingBottom: 8, gap: 8 },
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
  
  bottomPadding: { height: 70 },
  fab: {color: "#fff", position: "absolute", margin: 16, right: 0, bottom: 0, backgroundColor: "#6200ee" },
});