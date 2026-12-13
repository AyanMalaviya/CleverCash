// src/components/ExportStatementModal.tsx
import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    Modal,
    TouchableOpacity,
    ScrollView,
    Alert,
    Pressable,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Button } from 'react-native-paper';
import { NativeDateTimePicker } from './ui/NativeDateTimePicker';

import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { Account, Transaction, Category } from '../types/database';
import { getAccounts, getAllTransactions, getCategories, getTransactionsByAccount, parseTxDate } from '../database/services';
import {
    StatementType,
    ExportFormat,
    PeriodOption,
    getDateRangeForPeriod,
    exportAccountStatement,
    exportPartyIouStatement,
    exportIncomeExpenseStatement,
    exportBalanceSheetStatement,
    exportTrialBalanceStatement,
} from '../services/StatementExportService';

interface ExportStatementModalProps {
    visible: boolean;
    onClose: () => void;
    initialType?: StatementType;
    initialPartyAccount?: Account | null;
    initialAccount?: Account | null;
}

export const ExportStatementModal: React.FC<ExportStatementModalProps> = ({
    visible,
    onClose,
    initialType = 'ACCOUNT_STATEMENT',
    initialPartyAccount = null,
    initialAccount = null,
}) => {
    const { colors, isDark } = useAppTheme();
    const { currencySymbol } = useCurrency();
    const styles = createStyles(colors, isDark);

    const [statementType, setStatementType] = useState<StatementType>(
        initialPartyAccount ? 'PARTY_IOU' : (initialAccount ? 'ACCOUNT_STATEMENT' : initialType)
    );
    const [exportFormat, setExportFormat] = useState<ExportFormat>('PDF');
    const [period, setPeriod] = useState<PeriodOption>('THIS_MONTH');

    // Accounts & data
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [selectedParty, setSelectedParty] = useState<Account | null>(initialPartyAccount);
    const [selectedAccount, setSelectedAccount] = useState<Account | null>(initialAccount);
    const [selectedAccountId, setSelectedAccountId] = useState<number | 'ALL'>('ALL');

    // Custom date range state
    const [customStart, setCustomStart] = useState<Date>(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
    const [customEnd, setCustomEnd] = useState<Date>(new Date());
    const [showStartPicker, setShowStartPicker] = useState(false);
    const [showEndPicker, setShowEndPicker] = useState(false);

    const [isExporting, setIsExporting] = useState(false);
    const [prevVisible, setPrevVisible] = useState(false);

    if (visible && !prevVisible) {
        setPrevVisible(true);
        if (initialPartyAccount) {
            setStatementType('PARTY_IOU');
            setSelectedParty(initialPartyAccount);
        } else if (initialAccount) {
            setStatementType('ACCOUNT_STATEMENT');
            setSelectedAccount(initialAccount);
        } else {
            setStatementType(initialType);
        }
    } else if (!visible && prevVisible) {
        setPrevVisible(false);
    }

    useEffect(() => {
        let isMounted = true;
        if (!visible) return;

        const fetchData = async () => {
            try {
                const [accs, cats] = await Promise.all([getAccounts(), getCategories()]);
                if (!isMounted) return;
                setAccounts(accs);
                setCategories(cats);

                setSelectedParty(curr => {
                    if (curr) return curr;
                    if (initialPartyAccount) return initialPartyAccount;
                    return accs.find(a => a.type === 'IOU') || null;
                });

                setSelectedAccount(curr => {
                    if (curr) return curr;
                    if (initialAccount) return initialAccount;
                    return accs.find(a => a.type !== 'IOU') || null;
                });
            } catch (e) {
                console.error('Failed to load accounts for export:', e);
            }
        };

        fetchData();

        return () => {
            isMounted = false;
        };
    }, [visible, initialPartyAccount, initialAccount]);

    const normalAccounts = accounts.filter(a => a.type !== 'IOU');
    const iouAccounts = accounts.filter(a => a.type === 'IOU');

    const handleExport = async () => {
        setIsExporting(true);
        try {
            const dateRange = getDateRangeForPeriod(period, customStart, customEnd);
            const startStr = dateRange.startDate.toISOString();
            const endStr = dateRange.endDate.toISOString();

            if (statementType === 'ACCOUNT_STATEMENT') {
                const target = selectedAccount || normalAccounts[0];
                if (!target) {
                    Alert.alert('No Account', 'Please create or select an account first.');
                    setIsExporting(false);
                    return;
                }

                const allAccountTxs = await getTransactionsByAccount(target.id);
                const startMs = dateRange.startDate.getTime();
                const endMs = dateRange.endDate.getTime();
                const filteredTxs = period === 'ALL_TIME'
                    ? allAccountTxs
                    : allAccountTxs.filter((t: Transaction) => {
                        const ms = parseTxDate(t.date).getTime();
                        return ms >= startMs && ms <= endMs;
                    });

                if (filteredTxs.length === 0 && period !== 'ALL_TIME') {
                    Alert.alert('No Transactions', `No transactions found for ${target.name} in ${dateRange.label}.`);
                    setIsExporting(false);
                    return;
                }

                await exportAccountStatement({
                    account: target,
                    transactions: filteredTxs,
                    allAccountTransactions: allAccountTxs,
                    accounts,
                    categories,
                    periodLabel: dateRange.label,
                    startDateStr: startStr,
                    endDateStr: endStr,
                    isAllTime: period === 'ALL_TIME',
                    format: exportFormat,
                    currencySymbol: currencySymbol || 'INR',
                });
            } else if (statementType === 'PARTY_IOU') {
                if (!selectedParty) {
                    Alert.alert('Select Party', 'Please select a contact / IOU account to export.');
                    setIsExporting(false);
                    return;
                }

                const allPartyTxs = await getTransactionsByAccount(selectedParty.id);
                const startMs = dateRange.startDate.getTime();
                const endMs = dateRange.endDate.getTime();
                const filteredTxs = period === 'ALL_TIME'
                    ? allPartyTxs
                    : allPartyTxs.filter((t: Transaction) => {
                        const ms = parseTxDate(t.date).getTime();
                        return ms >= startMs && ms <= endMs;
                    });

                if (filteredTxs.length === 0) {
                    Alert.alert('No Transactions', `No transactions found for ${selectedParty.name} in ${dateRange.label}.`);
                    setIsExporting(false);
                    return;
                }

                await exportPartyIouStatement({
                    partyAccount: selectedParty,
                    transactions: filteredTxs,
                    periodLabel: dateRange.label,
                    format: exportFormat,
                    currencySymbol: currencySymbol || 'INR',
                });
            } else if (statementType === 'EXPENSE_SHEET') {
                const allTxs = await getAllTransactions();
                const startMs = dateRange.startDate.getTime();
                const endMs = dateRange.endDate.getTime();
                const filtered = allTxs.filter((t: Transaction) => {
                    if (period !== 'ALL_TIME') {
                        const ms = parseTxDate(t.date).getTime();
                        if (ms < startMs || ms > endMs) return false;
                    }
                    if (selectedAccountId !== 'ALL') {
                        return t.account_id === selectedAccountId || t.to_account_id === selectedAccountId;
                    }
                    return true;
                });

                if (filtered.length === 0) {
                    Alert.alert('No Transactions', `No transactions recorded for the selected period (${dateRange.label}).`);
                    setIsExporting(false);
                    return;
                }

                const targetAcc = selectedAccountId !== 'ALL' ? accounts.find(a => a.id === selectedAccountId) : null;

                await exportIncomeExpenseStatement({
                    transactions: filtered,
                    accounts,
                    categories,
                    periodLabel: dateRange.label,
                    format: exportFormat,
                    accountFilterName: targetAcc ? targetAcc.name : 'All Accounts',
                    currencySymbol: currencySymbol || 'INR',
                });
            } else if (statementType === 'BALANCE_SHEET') {
                await exportBalanceSheetStatement({
                    accounts,
                    format: exportFormat,
                    currencySymbol: currencySymbol || 'INR',
                });
            } else if (statementType === 'TRIAL_BALANCE') {
                const allTxs = await getAllTransactions();
                await exportTrialBalanceStatement({
                    accounts,
                    categories,
                    transactions: allTxs,
                    format: exportFormat,
                    currencySymbol: currencySymbol || 'INR',
                });
            }

            onClose();
        } catch (error: any) {
            console.error('Export error:', error);
            Alert.alert('Export Failed', error.message || 'Could not generate statement.');
        } finally {
            setIsExporting(false);
        }
    };

    return (
        <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose} />
            <View style={styles.sheetContainer}>
                {/* Header */}
                <View style={styles.sheetHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <MaterialCommunityIcons name="file-certificate-outline" size={24} color={colors.primary} />
                        <View>
                            <Text style={styles.sheetTitle}>Export Financial Statement</Text>
                            <Text style={styles.sheetSubtitle}>Accounting Standard (GAAP / IFRS Aligned)</Text>
                        </View>
                    </View>
                    <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                        <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
                    </TouchableOpacity>
                </View>

                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
                    {/* ── 1. Statement Type Selection (Grid) ── */}
                    <Text style={styles.sectionLabel}>SELECT ACCOUNTING STATEMENT</Text>
                    <View style={styles.typeGrid}>
                        {/* 1. General Ledger Account Statement */}
                        <TouchableOpacity
                            style={[styles.typeCard, statementType === 'ACCOUNT_STATEMENT' && styles.typeCardActive]}
                            onPress={() => setStatementType('ACCOUNT_STATEMENT')}
                        >
                            <MaterialCommunityIcons
                                name="bank-outline"
                                size={20}
                                color={statementType === 'ACCOUNT_STATEMENT' ? colors.primary : colors.textSecondary}
                            />
                            <Text style={[styles.typeCardTitle, statementType === 'ACCOUNT_STATEMENT' && { color: colors.primary }]}>
                                General Ledger Passbook
                            </Text>
                            <Text style={styles.typeCardSub}>Bank/Cash passbook with Dr/Cr reconciliation</Text>
                        </TouchableOpacity>

                        {/* 2. Counterparty / Debtor Statement */}
                        <TouchableOpacity
                            style={[styles.typeCard, statementType === 'PARTY_IOU' && styles.typeCardActive]}
                            onPress={() => setStatementType('PARTY_IOU')}
                        >
                            <MaterialCommunityIcons
                                name="account-details-outline"
                                size={20}
                                color={statementType === 'PARTY_IOU' ? colors.primary : colors.textSecondary}
                            />
                            <Text style={[styles.typeCardTitle, statementType === 'PARTY_IOU' && { color: colors.primary }]}>
                                Counterparty Ledger
                            </Text>
                            <Text style={styles.typeCardSub}>Accounts Receivable & Payable (IOU)</Text>
                        </TouchableOpacity>

                        {/* 3. Statement of Profit or Loss */}
                        <TouchableOpacity
                            style={[styles.typeCard, statementType === 'EXPENSE_SHEET' && styles.typeCardActive]}
                            onPress={() => setStatementType('EXPENSE_SHEET')}
                        >
                            <MaterialCommunityIcons
                                name="chart-box-outline"
                                size={20}
                                color={statementType === 'EXPENSE_SHEET' ? colors.primary : colors.textSecondary}
                            />
                            <Text style={[styles.typeCardTitle, statementType === 'EXPENSE_SHEET' && { color: colors.primary }]}>
                                Profit & Loss (P&L)
                            </Text>
                            <Text style={styles.typeCardSub}>Revenue, expenses & net surplus % analysis</Text>
                        </TouchableOpacity>

                        {/* 4. Statement of Financial Position */}
                        <TouchableOpacity
                            style={[styles.typeCard, statementType === 'BALANCE_SHEET' && styles.typeCardActive]}
                            onPress={() => setStatementType('BALANCE_SHEET')}
                        >
                            <MaterialCommunityIcons
                                name="scale-balance"
                                size={20}
                                color={statementType === 'BALANCE_SHEET' ? colors.primary : colors.textSecondary}
                            />
                            <Text style={[styles.typeCardTitle, statementType === 'BALANCE_SHEET' && { color: colors.primary }]}>
                                Balance Sheet
                            </Text>
                            <Text style={styles.typeCardSub}>Assets = Liabilities + Equity proof</Text>
                        </TouchableOpacity>

                        {/* 5. Trial Balance */}
                        <TouchableOpacity
                            style={[styles.typeCardWide, statementType === 'TRIAL_BALANCE' && styles.typeCardActive]}
                            onPress={() => setStatementType('TRIAL_BALANCE')}
                        >
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <MaterialCommunityIcons
                                    name="calculator-variant-outline"
                                    size={18}
                                    color={statementType === 'TRIAL_BALANCE' ? colors.primary : colors.textSecondary}
                                />
                                <Text style={[styles.typeCardTitle, statementType === 'TRIAL_BALANCE' && { color: colors.primary }]}>
                                    Trial Balance & Equilibrium
                                </Text>
                            </View>
                            <Text style={styles.typeCardSub}>Mathematical verification of Debits = Credits across all ledgers</Text>
                        </TouchableOpacity>
                    </View>

                    {/* ── Conditional Account Picker for Account Statement ── */}
                    {statementType === 'ACCOUNT_STATEMENT' && (
                        <View style={{ marginTop: 14 }}>
                            <Text style={styles.sectionLabel}>SELECT BANK / CASH ACCOUNT</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
                                {normalAccounts.map(acc => {
                                    const isSel = selectedAccount?.id === acc.id;
                                    return (
                                        <TouchableOpacity
                                            key={acc.id}
                                            style={[styles.partyChip, isSel && styles.partyChipActive]}
                                            onPress={() => setSelectedAccount(acc)}
                                        >
                                            <MaterialCommunityIcons
                                                name={acc.type === 'BANK' ? 'bank' : acc.type === 'CREDIT' ? 'credit-card' : 'cash'}
                                                size={14}
                                                color={isSel ? colors.primary : colors.textSecondary}
                                            />
                                            <Text style={[styles.partyChipText, isSel && { color: colors.primary, fontWeight: '800' }]}>
                                                {acc.name} ({acc.type})
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        </View>
                    )}

                    {/* ── Conditional Party Picker for IOU ── */}
                    {statementType === 'PARTY_IOU' && (
                        <View style={{ marginTop: 14 }}>
                            <Text style={styles.sectionLabel}>SELECT COUNTERPARTY (IOU DEBTOR / CREDITOR)</Text>
                            {iouAccounts.length === 0 ? (
                                <Text style={styles.helperText}>No IOU accounts found.</Text>
                            ) : (
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
                                    {iouAccounts.map(iou => {
                                        const isSel = selectedParty?.id === iou.id;
                                        return (
                                            <TouchableOpacity
                                                key={iou.id}
                                                style={[styles.partyChip, isSel && styles.partyChipActive]}
                                                onPress={() => setSelectedParty(iou)}
                                            >
                                                <MaterialCommunityIcons
                                                    name="account"
                                                    size={14}
                                                    color={isSel ? colors.primary : colors.textSecondary}
                                                />
                                                <Text style={[styles.partyChipText, isSel && { color: colors.primary, fontWeight: '800' }]}>
                                                    {iou.name}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </ScrollView>
                            )}
                        </View>
                    )}

                    {/* ── Conditional Account Scope for Expense Sheet ── */}
                    {statementType === 'EXPENSE_SHEET' && (
                        <View style={{ marginTop: 14 }}>
                            <Text style={styles.sectionLabel}>REPORTING ACCOUNT SCOPE</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
                                <TouchableOpacity
                                    style={[styles.partyChip, selectedAccountId === 'ALL' && styles.partyChipActive]}
                                    onPress={() => setSelectedAccountId('ALL')}
                                >
                                    <Text style={[styles.partyChipText, selectedAccountId === 'ALL' && { color: colors.primary, fontWeight: '800' }]}>
                                        All Accounts (Consolidated)
                                    </Text>
                                </TouchableOpacity>
                                {normalAccounts.map(acc => {
                                    const isSel = selectedAccountId === acc.id;
                                    return (
                                        <TouchableOpacity
                                            key={acc.id}
                                            style={[styles.partyChip, isSel && styles.partyChipActive]}
                                            onPress={() => setSelectedAccountId(acc.id)}
                                        >
                                            <Text style={[styles.partyChipText, isSel && { color: colors.primary, fontWeight: '800' }]}>
                                                {acc.name}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        </View>
                    )}

                    {/* ── 2. Time Period Selection (Not needed for Balance Sheet or Trial Balance) ── */}
                    {statementType !== 'BALANCE_SHEET' && statementType !== 'TRIAL_BALANCE' && (
                        <View style={{ marginTop: 14 }}>
                            <Text style={styles.sectionLabel}>STATEMENT PERIOD</Text>
                            <View style={styles.periodChipsWrap}>
                                {(
                                    [
                                        { key: 'THIS_MONTH', label: 'This Month' },
                                        { key: 'LAST_MONTH', label: 'Last Month' },
                                        { key: 'THIS_YEAR', label: 'Financial Year' },
                                        { key: 'LAST_YEAR', label: 'Last Year' },
                                        { key: 'ALL_TIME', label: 'All Time' },
                                        { key: 'CUSTOM', label: 'Custom Range' },
                                    ] as { key: PeriodOption; label: string }[]
                                ).map(p => {
                                    const isSel = period === p.key;
                                    return (
                                        <TouchableOpacity
                                            key={p.key}
                                            style={[styles.periodChip, isSel && styles.periodChipActive]}
                                            onPress={() => setPeriod(p.key)}
                                        >
                                            <Text style={[styles.periodChipText, isSel && styles.periodChipTextActive]}>
                                                {p.label}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>

                            {/* Custom Date Inputs */}
                            {period === 'CUSTOM' && (
                                <View style={styles.customDateRow}>
                                    <TouchableOpacity style={styles.datePickerBtn} onPress={() => setShowStartPicker(true)}>
                                        <Text style={styles.datePickerLabel}>FROM</Text>
                                        <Text style={styles.datePickerValue}>{customStart.toISOString().substring(0, 10)}</Text>
                                    </TouchableOpacity>
                                    <MaterialCommunityIcons name="arrow-right" size={16} color={colors.textSecondary} />
                                    <TouchableOpacity style={styles.datePickerBtn} onPress={() => setShowEndPicker(true)}>
                                        <Text style={styles.datePickerLabel}>TO</Text>
                                        <Text style={styles.datePickerValue}>{customEnd.toISOString().substring(0, 10)}</Text>
                                    </TouchableOpacity>
                                </View>
                            )}
                        </View>
                    )}

                    {/* ── 3. Export Format Selection (PDF vs XLSX vs CSV) ── */}
                    <View style={{ marginTop: 16 }}>
                        <Text style={styles.sectionLabel}>EXPORT FORMAT & ENGINE</Text>
                        <View style={styles.formatRow}>
                            {/* PDF */}
                            <TouchableOpacity
                                style={[styles.formatBtn, exportFormat === 'PDF' && styles.formatBtnActive]}
                                onPress={() => setExportFormat('PDF')}
                            >
                                <MaterialCommunityIcons
                                    name="file-pdf-box"
                                    size={24}
                                    color={exportFormat === 'PDF' ? '#ef4444' : colors.textSecondary}
                                />
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.formatBtnTitle, exportFormat === 'PDF' && { color: '#ef4444' }]}>
                                        Accounting PDF Document (.pdf)
                                    </Text>
                                    <Text style={styles.formatBtnSub}>Printable A4 with double underlines, GAAP/IFRS layout & verification seal</Text>
                                </View>
                                {exportFormat === 'PDF' && (
                                    <MaterialCommunityIcons name="check-circle" size={18} color="#ef4444" />
                                )}
                            </TouchableOpacity>

                            {/* Excel XLSX */}
                            <TouchableOpacity
                                style={[styles.formatBtn, exportFormat === 'XLSX' && styles.formatBtnActive]}
                                onPress={() => setExportFormat('XLSX')}
                            >
                                <MaterialCommunityIcons
                                    name="file-excel-box"
                                    size={24}
                                    color={exportFormat === 'XLSX' ? '#10b981' : colors.textSecondary}
                                />
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.formatBtnTitle, exportFormat === 'XLSX' && { color: '#10b981' }]}>
                                        Formatted Excel Workbook (.xlsx)
                                    </Text>
                                    <Text style={styles.formatBtnSub}>Styled cells, auto-sum formulas, accounting numbers & freeze panes</Text>
                                </View>
                                {exportFormat === 'XLSX' && (
                                    <MaterialCommunityIcons name="check-circle" size={18} color="#10b981" />
                                )}
                            </TouchableOpacity>

                            {/* CSV */}
                            <TouchableOpacity
                                style={[styles.formatBtn, exportFormat === 'CSV' && styles.formatBtnActive]}
                                onPress={() => setExportFormat('CSV')}
                            >
                                <MaterialCommunityIcons
                                    name="file-delimited"
                                    size={24}
                                    color={exportFormat === 'CSV' ? '#3b82f6' : colors.textSecondary}
                                />
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.formatBtnTitle, exportFormat === 'CSV' && { color: '#3b82f6' }]}>
                                        Raw Data Spreadsheet (.csv)
                                    </Text>
                                    <Text style={styles.formatBtnSub}>RFC 4180 standard for importing into GnuCash, Firefly III, or Python</Text>
                                </View>
                                {exportFormat === 'CSV' && (
                                    <MaterialCommunityIcons name="check-circle" size={18} color="#3b82f6" />
                                )}
                            </TouchableOpacity>
                        </View>
                    </View>

                    {/* ── Export Action Button ── */}
                    <Button
                        mode="contained"
                        buttonColor={colors.primary}
                        textColor={colors.onPrimary}
                        icon={isExporting ? undefined : "share-variant"}
                        loading={isExporting}
                        disabled={isExporting}
                        style={styles.exportSubmitBtn}
                        contentStyle={{ height: 48 }}
                        labelStyle={{ fontSize: 14, fontWeight: '800', letterSpacing: 0.5 }}
                        onPress={handleExport}
                    >
                        {isExporting ? 'Generating Statement...' : `Generate & Share ${exportFormat}`}
                    </Button>
                </ScrollView>

                {/* Date Picker Modals */}
                {showStartPicker && (
                    <NativeDateTimePicker
                        value={customStart}
                        mode="date"
                        display="default"
                        onChange={(_e, date) => {
                            setShowStartPicker(false);
                            if (date) setCustomStart(date);
                        }}
                        onDismiss={() => setShowStartPicker(false)}
                    />
                )}
                {showEndPicker && (
                    <NativeDateTimePicker
                        value={customEnd}
                        mode="date"
                        display="default"
                        onChange={(_e, date) => {
                            setShowEndPicker(false);
                            if (date) setCustomEnd(date);
                        }}
                        onDismiss={() => setShowEndPicker(false)}
                    />
                )}
            </View>
        </Modal>
    );
};

const createStyles = (colors: AppColors, isDark: boolean) =>
    StyleSheet.create({
        backdrop: {
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.5)',
        },
        sheetContainer: {
            backgroundColor: colors.surface,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            maxHeight: '92%',
            paddingHorizontal: 16,
            paddingTop: 16,
            borderWidth: 1,
            borderColor: colors.border,
            elevation: 10,
        },
        sheetHeader: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingBottom: 14,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
            marginBottom: 12,
        },
        sheetTitle: {
            fontSize: 16.5,
            fontWeight: '800',
            color: colors.text,
        },
        sheetSubtitle: {
            fontSize: 10,
            fontWeight: '600',
            color: colors.textSecondary,
            marginTop: 1,
        },
        sectionLabel: {
            fontSize: 10,
            fontWeight: '800',
            color: colors.textSecondary,
            letterSpacing: 0.6,
            marginBottom: 8,
        },
        typeGrid: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
        },
        typeCard: {
            width: '48.5%',
            backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
            borderWidth: 1.5,
            borderColor: colors.border,
            borderRadius: 14,
            padding: 10,
            alignItems: 'center',
            gap: 4,
        },
        typeCardWide: {
            width: '100%',
            backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
            borderWidth: 1.5,
            borderColor: colors.border,
            borderRadius: 14,
            padding: 10,
            alignItems: 'center',
            gap: 4,
        },
        typeCardActive: {
            borderColor: colors.primary,
            backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#eff6ff',
        },
        typeCardTitle: {
            fontSize: 11,
            fontWeight: '700',
            color: colors.text,
            textAlign: 'center',
        },
        typeCardSub: {
            fontSize: 9.5,
            color: colors.textSecondary,
            textAlign: 'center',
        },
        partyChip: {
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9',
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 20,
            paddingHorizontal: 12,
            paddingVertical: 6,
            gap: 4,
        },
        partyChipActive: {
            borderColor: colors.primary,
            backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#eff6ff',
        },
        partyChipText: {
            fontSize: 12,
            fontWeight: '600',
            color: colors.text,
        },
        helperText: {
            fontSize: 12,
            color: colors.textSecondary,
            fontStyle: 'italic',
        },
        periodChipsWrap: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 6,
        },
        periodChip: {
            backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 10,
            paddingHorizontal: 12,
            paddingVertical: 6,
        },
        periodChipActive: {
            backgroundColor: colors.primary,
            borderColor: colors.primary,
        },
        periodChipText: {
            fontSize: 11.5,
            fontWeight: '600',
            color: colors.text,
        },
        periodChipTextActive: {
            color: colors.onPrimary,
            fontWeight: '800',
        },
        customDateRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            marginTop: 10,
        },
        datePickerBtn: {
            flex: 1,
            backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 10,
            padding: 8,
        },
        datePickerLabel: {
            fontSize: 9,
            fontWeight: '800',
            color: colors.textSecondary,
        },
        datePickerValue: {
            fontSize: 12,
            fontWeight: '700',
            color: colors.text,
            marginTop: 2,
        },
        formatRow: {
            gap: 8,
        },
        formatBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
            borderWidth: 1.5,
            borderColor: colors.border,
            borderRadius: 14,
            padding: 10,
            gap: 10,
        },
        formatBtnActive: {
            borderColor: colors.primary,
            backgroundColor: isDark ? 'rgba(99, 102, 241, 0.12)' : '#f5f3ff',
        },
        formatBtnTitle: {
            fontSize: 12,
            fontWeight: '700',
            color: colors.text,
        },
        formatBtnSub: {
            fontSize: 10,
            color: colors.textSecondary,
            marginTop: 1,
        },
        exportSubmitBtn: {
            marginTop: 20,
            borderRadius: 14,
        },
    });
