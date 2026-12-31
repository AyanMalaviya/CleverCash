// src/components/LocalSplitGroupDetailView.tsx
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
    View, StyleSheet, ScrollView, TouchableOpacity, Alert,
    Modal, TextInput, Share, Platform, ToastAndroid,
} from 'react-native';
import { Text, FAB, Button, IconButton, ActivityIndicator } from 'react-native-paper';
import { KeyboardModalContainer, NativeSwitch } from './ui';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { formatTxDateTime } from '../utils/dateUtils';
import * as ImagePicker from 'expo-image-picker';
import { CategoryIcon } from './CategoryIcon';
import { isCustomIcon, compressCategoryIconForFirestore } from '../utils/categoryIcon';
import { getCategoryMeta } from '../utils/groupCategories';
import { UpiQrDisplayModal } from './UpiQrDisplayModal';
import {
    LocalSplitGroup, LocalSplitMember, LocalSplitExpense,
    LocalMemberBalance, LocalSimplifiedDebt,
    getLocalGroupMembers, getLocalGroupExpenses,
    getLocalGroupById,
    calculateLocalGroupBalances, addLocalExpense,
    deleteLocalExpense, recordLocalSettlement,
    addLocalMember, deleteLocalGroup,
    formatWhatsAppSettlementSummary,
    formatWhatsAppExpenseShare,
    updateYourUpiToAllGroups,
    getLocalGroupUnimportedYourShare,
    closeLocalGroupAndExportToApp,
    linkLocalExpenseToPersonalTx,
    unlinkLocalExpenseFromPersonalTx,
    getGroupAlreadyLinkedExpenseOutflow,
} from '../services/LocalSplitService';
import { roundMoney } from '../utils/moneyMath';
import {
    getAccounts, getCategories,
    addTransaction,
    syncGroupBalanceToLocalIou, syncMultipleGroupBalancesToLocalIou,
} from '../database/services';
import { Account, Category } from '../types/database';
import { executeUpiPayment, handleUpiFailureRecovery } from '../services/UpiService';
import {
    buildCloseGroupCompletionMessage,
    computeCloseGroupAccountPlan,
    getClosedGroupArchiveCardSubtitle,
    getClosedGroupBannerSubtitle,
    getCloseGroupCompletionAlertTitle,
    getCloseGroupConfirmButtonLabel,
    getCloseGroupModalAccountSubtitle,
} from '../utils/cleverSplitCloseSummary';
import { ImportIouDebtItem, ImportIouModal } from './ImportIouModal';


export const formatMemberLabel = (name?: string | null, isYou?: boolean | number): string => {
    const clean = (name || '').trim() || 'Member';
    if (!isYou) return clean;
    if (clean.toLowerCase() === 'you') return 'You';
    return `${clean} (You)`;
};

interface LocalSplitGroupDetailViewProps {
    groupId: number;
    onBack: () => void;
    userUpiId?: string | null;
    initialTab?: 'expenses' | 'balances' | 'settle';
    onOpenProfile?: () => void;
}

export const LocalSplitGroupDetailView: React.FC<LocalSplitGroupDetailViewProps> = ({
    groupId,
    onBack,
    userUpiId,
    initialTab,
    onOpenProfile,
}) => {
    const { colors, isDark } = useAppTheme();
    const { formatAmount, currencySymbol } = useCurrency();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    // Data state
    const [loading, setLoading] = useState(true);
    const [group, setGroup] = useState<LocalSplitGroup | null>(null);
    const [members, setMembers] = useState<LocalSplitMember[]>([]);
    const [expenses, setExpenses] = useState<LocalSplitExpense[]>([]);
    const [memberBalances, setMemberBalances] = useState<LocalMemberBalance[]>([]);
    const [simplifiedDebts, setSimplifiedDebts] = useState<LocalSimplifiedDebt[]>([]);
    const [totalSpent, setTotalSpent] = useState(0);
    const [yourBalance, setYourBalance] = useState(0);

    // Active sub-tab: 'expenses' | 'balances' | 'settle'
    const [activeTab, setActiveTab] = useState<'expenses' | 'balances' | 'settle'>(initialTab || 'expenses');

    // Modals
    const [showAddExpenseModal, setShowAddExpenseModal] = useState(false);
    const [showAddMemberModal, setShowAddMemberModal] = useState(false);
    const [showSettlementModal, setShowSettlementModal] = useState(false);
    const [showCloseGroupModal, setShowCloseGroupModal] = useState(false);
    const [isClosingGroup, setIsClosingGroup] = useState(false);
    const [yourShareAmount, setYourShareAmount] = useState<number>(0);
    const [unimportedShareAmount, setUnimportedShareAmount] = useState<number>(0);
    const [alreadyImportedShareAmount, setAlreadyImportedShareAmount] = useState<number>(0);
    const [alreadyLinkedExpenseOutflowAmount, setAlreadyLinkedExpenseOutflowAmount] = useState<number>(0);
    const [linkedSettlementOutflowAmount, setLinkedSettlementOutflowAmount] = useState<number>(0);
    const [linkedSettlementInflowAmount, setLinkedSettlementInflowAmount] = useState<number>(0);
    const [closeRecordExpense, setCloseRecordExpense] = useState(true);
    const [closeAccountId, setCloseAccountId] = useState<number | null>(null);
    const [closeCategoryId, setCloseCategoryId] = useState<number | null>(null);
    const [closeImportIous, setCloseImportIous] = useState(true);
    const [importIouModalState, setImportIouModalState] = useState<{
        visible: boolean;
        debts: ImportIouDebtItem[];
    }>({ visible: false, debts: [] });

    // Individual expense import modal state
    const [importExpenseModal, setImportExpenseModal] = useState<{
        visible: boolean;
        expense: LocalSplitExpense | null;
        mode: 'SHARE_ONLY' | 'FULL_AMOUNT';
        accountId: number | null;
        categoryId: number | null;
        amount: string;
        title: string;
        notes: string;
    }>({
        visible: false,
        expense: null,
        mode: 'SHARE_ONLY',
        accountId: null,
        categoryId: null,
        amount: '',
        title: '',
        notes: '',
    });
    const [isImportingExpense, setIsImportingExpense] = useState(false);

    const [qrModalData, setQrModalData] = useState<{
        visible: boolean;
        upiId: string;
        amount: number;
        payeeName: string;
    }>({ visible: false, upiId: '', amount: 0, payeeName: '' });

    // Settlement prefill
    const [settlePayerId, setSettlePayerId] = useState<number | null>(null);
    const [settlePayeeId, setSettlePayeeId] = useState<number | null>(null);
    const [settleAmount, setSettleAmount] = useState<string>('');
    const [settleMethod, setSettleMethod] = useState<'CASH' | 'UPI' | 'OTHER'>('CASH');
    const [settleLinkAccount, setSettleLinkAccount] = useState(false);
    const [settleAccountId, setSettleAccountId] = useState<number | null>(null);

    // Personal finance integration accounts & categories
    const [personalAccounts, setPersonalAccounts] = useState<Account[]>([]);
    const [personalCategories, setPersonalCategories] = useState<Category[]>([]);

    // Load group data
    const loadGroupData = useCallback(async () => {
        try {
            const groupInfo = await getLocalGroupById(groupId);
            if (groupInfo) setGroup(groupInfo);

            const membersData = await getLocalGroupMembers(groupId);
            setMembers(membersData);

            const expensesData = await getLocalGroupExpenses(groupId);
            setExpenses(expensesData);

            const calcResult = await calculateLocalGroupBalances(groupId);
            setTotalSpent(calcResult.totalGroupSpent);
            setYourBalance(calcResult.yourBalance);
            setMemberBalances(calcResult.memberBalances);
            setSimplifiedDebts(calcResult.simplifiedDebts);
            setLinkedSettlementOutflowAmount(calcResult.linkedSettlementOutflow || 0);
            setLinkedSettlementInflowAmount(calcResult.linkedSettlementInflow || 0);
            if (
                calcResult.linkedExpenseIds &&
                calcResult.linkedExpenseIds.length > 0 &&
                typeof getGroupAlreadyLinkedExpenseOutflow === 'function'
            ) {
                const outflow = await getGroupAlreadyLinkedExpenseOutflow(calcResult.linkedExpenseIds, 0);
                setAlreadyLinkedExpenseOutflowAmount(outflow);
            } else {
                setAlreadyLinkedExpenseOutflowAmount(0);
            }

            const accs = await getAccounts();
            const spendableAccs = accs.filter(a => a.type !== 'IOU');
            setPersonalAccounts(spendableAccs);
            const cats = await getCategories();
            setPersonalCategories(cats);
        } catch (e) {
            console.warn('Failed to load local group data:', e);
        } finally {
            setLoading(false);
        }
    }, [groupId]);

    useEffect(() => {
        let isMounted = true;
        (async () => {
            if (!isMounted) return;
            await loadGroupData();
        })();
        return () => {
            isMounted = false;
        };
    }, [loadGroupData]);

    const youMember = useMemo(() => members.find(m => m.is_you === 1), [members]);

    // Handle Share WhatsApp summary
    const handleShareWhatsApp = async () => {
        try {
            const summaryText = formatWhatsAppSettlementSummary(
                group?.name || 'Group',
                currencySymbol,
                totalSpent,
                simplifiedDebts
            );
            await Share.share({
                title: `${group?.name} Settlement Summary`,
                message: summaryText,
            });
        } catch (e) {
            console.warn('Share error:', e);
        }
    };

    const handleShareSingleExpense = async (exp: LocalSplitExpense) => {
        try {
            const splitsData = (exp.splits || []).map(s => ({
                name: s.member_name || 'Member',
                amount: s.owed_amount,
                isPaid: false,
            }));
            const text = formatWhatsAppExpenseShare(
                group?.name || 'Group',
                exp.title,
                exp.amount,
                exp.paid_by_member_name || 'Member',
                currencySymbol,
                splitsData,
                exp.category
            );
            await Share.share({ message: text });
        } catch { /* cancelled */ }
    };

    // Fast-settle button press from debt card
    const handleInitiateSettle = (debt: LocalSimplifiedDebt) => {
        setSettlePayerId(debt.fromMemberId);
        setSettlePayeeId(debt.toMemberId);
        setSettleAmount(debt.amount.toString());
        setSettleMethod(debt.toUpiId ? 'UPI' : 'CASH');
        setSettleLinkAccount(false);
        if (personalAccounts.length > 0) {
            setSettleAccountId(personalAccounts[0].id);
        }
        setShowSettlementModal(true);
    };

    // Open QR Code modal for debt
    const handleOpenQrForDebt = (debt: LocalSimplifiedDebt) => {
        const upi = debt.toUpiId || (debt.toIsYou ? (userUpiId || youMember?.upi_id) : '') || '';
        setQrModalData({
            visible: true,
            upiId: upi,
            amount: debt.amount,
            payeeName: debt.toMemberName,
        });
    };

    // Open QR Code to show user's own QR to friends
    const handleShowMyQr = (initialAmount: number = 0) => {
        const myUpi = userUpiId || youMember?.upi_id || '';
        const myName = youMember?.name || 'You';
        setQrModalData({
            visible: true,
            upiId: myUpi,
            amount: initialAmount,
            payeeName: myName,
        });
    };

    // Pay UPI app directly
    const handlePayViaUpiApp = async (debt: LocalSimplifiedDebt) => {
        if (!debt.toUpiId) {
            Alert.alert('No UPI ID', `${debt.toMemberName} does not have a UPI ID saved.`);
            return;
        }
        const note = `${group?.name || 'CleverSplit'} Settlement`;
        try {
            const res = await executeUpiPayment({
                upiId: debt.toUpiId,
                name: debt.toMemberName,
                amount: debt.amount,
                note,
            });
            if (!res.launched) {
                Alert.alert('Cannot Open UPI', 'No UPI payment app found. Please ensure Google Pay, PhonePe, Paytm, PayZapp, or BHIM is installed.');
            } else if (res.status === 'FAILURE') {
                await handleUpiFailureRecovery({
                    upiId: debt.toUpiId,
                    payeeName: debt.toMemberName,
                    amount: debt.amount,
                    note,
                    alreadyOmittedAmount: Boolean(res.omittedUnsignedAmount),
                });
            } else if (res.omittedUnsignedAmount && debt.amount > 0 && Platform.OS === 'android') {
                ToastAndroid.show(
                    `Recipient ready — enter ₹${debt.amount.toFixed(2)} in UPI app (safe P2P mode).`,
                    ToastAndroid.LONG
                );
            }
        } catch (e) {
            console.warn('UPI app launch error:', e);
        }
    };

    // Submit Settlement
    const handleSubmitSettlement = async () => {
        if (!settlePayerId || !settlePayeeId) {
            Alert.alert('Missing Selection', 'Please select who paid and who received.');
            return;
        }
        const amt = parseFloat(settleAmount);
        if (isNaN(amt) || amt <= 0) {
            Alert.alert('Invalid Amount', 'Please enter a valid amount.');
            return;
        }

        try {
            await recordLocalSettlement(
                groupId,
                settlePayerId,
                settlePayeeId,
                amt,
                settleMethod,
                undefined,
                settleLinkAccount ? settleAccountId : null
            );
            setShowSettlementModal(false);
            if (Platform.OS === 'android') ToastAndroid.show('Settlement recorded! ✅', ToastAndroid.SHORT);
            await loadGroupData();
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to record settlement.');
        }
    };

    // Open Final Settlement & Close Group Modal
    const handleOpenCloseGroupModal = async () => {
        try {
            const shareInfo = await getLocalGroupUnimportedYourShare(groupId);
            setYourShareAmount(shareInfo.totalShare);
            setUnimportedShareAmount(shareInfo.unimportedShare);
            setAlreadyImportedShareAmount(shareInfo.alreadyImportedShare);

            const preCloseCalc = await calculateLocalGroupBalances(groupId, true);
            setLinkedSettlementOutflowAmount(preCloseCalc.linkedSettlementOutflow || 0);
            setLinkedSettlementInflowAmount(preCloseCalc.linkedSettlementInflow || 0);
            if (
                preCloseCalc.linkedExpenseIds &&
                preCloseCalc.linkedExpenseIds.length > 0 &&
                typeof getGroupAlreadyLinkedExpenseOutflow === 'function'
            ) {
                const outflow = await getGroupAlreadyLinkedExpenseOutflow(
                    preCloseCalc.linkedExpenseIds,
                    shareInfo.alreadyImportedShare
                );
                setAlreadyLinkedExpenseOutflowAmount(outflow);
            } else {
                setAlreadyLinkedExpenseOutflowAmount(shareInfo.alreadyImportedShare);
            }

            if (!closeAccountId && personalAccounts.length > 0) {
                setCloseAccountId(personalAccounts[0].id);
            }
            if (!closeCategoryId && personalCategories.length > 0) {
                const travelOrFood = personalCategories.find(c =>
                    c.name.toLowerCase().includes('travel') ||
                    c.name.toLowerCase().includes('trip') ||
                    c.name.toLowerCase().includes('food')
                );
                setCloseCategoryId(travelOrFood ? travelOrFood.id : personalCategories[0].id);
            }
            setShowCloseGroupModal(true);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to open settlement modal.');
        }
    };

    // Calculate debts where "You" owe friends vs "Friends" owe You
    const debtsYouOweInCloseModal = useMemo(
        () => simplifiedDebts.filter(d => d.fromIsYou && !d.toIsYou && d.amount > 0.01),
        [simplifiedDebts]
    );
    const totalYouOweInCloseModal = useMemo(
        () => roundMoney(debtsYouOweInCloseModal.reduce((sum, d) => sum + d.amount, 0)),
        [debtsYouOweInCloseModal]
    );
    const debtsTheyOweInCloseModal = useMemo(
        () => simplifiedDebts.filter(d => d.toIsYou && !d.fromIsYou && d.amount > 0.01),
        [simplifiedDebts]
    );
    const totalTheyOweInCloseModal = useMemo(
        () => roundMoney(debtsTheyOweInCloseModal.reduce((sum, d) => sum + d.amount, 0)),
        [debtsTheyOweInCloseModal]
    );
    const closePlanPreview = useMemo(
        () =>
            computeCloseGroupAccountPlan({
                recordExpense: closeRecordExpense,
                importUnsettledIous: closeImportIous,
                totalShare: yourShareAmount,
                alreadyImportedShare: alreadyImportedShareAmount,
                unimportedShare: unimportedShareAmount,
                yourBalance,
                totalYouOwe: totalYouOweInCloseModal,
                totalTheyOwe: totalTheyOweInCloseModal,
                alreadyLinkedExpenseOutflow: alreadyLinkedExpenseOutflowAmount || alreadyImportedShareAmount,
                linkedSettlementOutflow: linkedSettlementOutflowAmount,
                linkedSettlementInflow: linkedSettlementInflowAmount,
            }),
        [
            closeRecordExpense,
            closeImportIous,
            yourShareAmount,
            alreadyImportedShareAmount,
            unimportedShareAmount,
            yourBalance,
            totalYouOweInCloseModal,
            totalTheyOweInCloseModal,
            alreadyLinkedExpenseOutflowAmount,
            linkedSettlementOutflowAmount,
            linkedSettlementInflowAmount,
        ]
    );
    const netBankExpenseAmountInCloseModal = closePlanPreview.bankExpenseAmount;
    const hasPersonalAccountImpactInCloseModal =
        netBankExpenseAmountInCloseModal > 0 ||
        closePlanPreview.lentBankOutflow > 0 ||
        Math.abs(closePlanPreview.reimbursementAdjustment) > 0.01;
    const shouldShowAccountSectionInCloseModal =
        personalAccounts.length > 0 &&
        (unimportedShareAmount > 0 ||
            (closeImportIous && totalTheyOweInCloseModal > 0) ||
            Math.abs(closePlanPreview.reimbursementAdjustment) > 0.01);

    // Confirm Closing Group & Moving to CleverCash
    const handleConfirmCloseGroup = async () => {
        const willRecordBankExpense = closeRecordExpense && hasPersonalAccountImpactInCloseModal;
        if (willRecordBankExpense && !closeAccountId) {
            Alert.alert('Select Account', 'Please choose an account to record your group balances.');
            return;
        }
        setIsClosingGroup(true);
        try {
            const chosenAcc = personalAccounts.find(a => a.id === closeAccountId);
            const activeBankExport = willRecordBankExpense && Boolean(closeAccountId);
            const result = await closeLocalGroupAndExportToApp({
                groupId,
                recordExpense: activeBankExport,
                accountId: activeBankExport ? (closeAccountId || undefined) : undefined,
                accountName: activeBankExport ? chosenAcc?.name : undefined,
                categoryId: activeBankExport ? (closeCategoryId || undefined) : undefined,
                importUnsettledIous: closeImportIous,
            });

            setShowCloseGroupModal(false);
            await loadGroupData();

            const msg = buildCloseGroupCompletionMessage({
                expenseTxId: result.expenseTxId ?? null,
                recordedBankAmount: result.finalShare,
                bankExpenseAmount: result.breakdown?.bankExpenseAmount,
                lentBankAmount: result.breakdown?.lentBankAmount,
                reimbursementAdjustment: result.breakdown?.reimbursementAdjustment,
                accountName: result.expenseTxId ? chosenAcc?.name : null,
                importedIousCount: result.importedIousCount,
                importIousSelected: closeImportIous,
                formatAmount,
            });
            const alertTitle = getCloseGroupCompletionAlertTitle({
                expenseTxId: result.expenseTxId,
                importedIousCount: result.importedIousCount,
            });

            Alert.alert(alertTitle, msg);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to finalize and close group.');
        } finally {
            setIsClosingGroup(false);
        }
    };

    // Open Import Expense Modal
    const handleOpenImportExpenseModal = (exp: LocalSplitExpense) => {
        const youSplit = exp.splits?.find(s => {
            const member = members.find(m => m.id === s.member_id);
            return member?.is_you === 1;
        });
        const shareAmt = youSplit ? youSplit.owed_amount : (exp.amount / Math.max(exp.splits?.length || 1, 1));
        const isPaidByYou = Boolean(youMember && exp.paid_by_member_id === youMember.id);
        const matchedCat = personalCategories.find(c => c.name.toLowerCase() === (exp.category || '').toLowerCase());

        setImportExpenseModal({
            visible: true,
            expense: exp,
            mode: isPaidByYou ? 'FULL_AMOUNT' : 'SHARE_ONLY',
            accountId: personalAccounts[0]?.id || null,
            categoryId: matchedCat ? matchedCat.id : (personalCategories[0]?.id || null),
            amount: isPaidByYou ? exp.amount.toFixed(2) : (shareAmt > 0 ? shareAmt.toFixed(2) : exp.amount.toFixed(2)),
            title: `CleverSplit: ${exp.title}`,
            notes: `Imported from ${group?.name || 'group'} • ${exp.paid_by_member_name ? `Paid by ${exp.paid_by_member_name}` : ''}`.trim(),
        });
    };

    // Confirm Import Expense to CleverCash
    const handleConfirmImportExpense = async () => {
        const { expense, accountId, categoryId, amount, title, notes } = importExpenseModal;
        if (!expense) return;
        const amt = parseFloat(amount);
        if (isNaN(amt) || amt <= 0) {
            Alert.alert('Invalid Amount', 'Please enter a valid expense amount.');
            return;
        }
        if (!accountId) {
            Alert.alert('Select Account', 'Please choose a personal account to record this expense.');
            return;
        }

        setIsImportingExpense(true);
        try {
            const chosenAcc = personalAccounts.find(a => a.id === accountId);
            const txId = await addTransaction(
                amt,
                'EXPENSE',
                accountId,
                title.trim() || expense.title,
                categoryId || undefined,
                notes.trim() || undefined,
                expense.receipt_uri || undefined,
                expense.date || new Date().toISOString()
            );

            await linkLocalExpenseToPersonalTx(expense.id, txId);
            setImportExpenseModal(prev => ({ ...prev, visible: false }));
            await loadGroupData();
            if (Platform.OS === 'android') {
                ToastAndroid.show(`Imported to ${chosenAcc?.name || 'Account'}! 💳`, ToastAndroid.SHORT);
            } else {
                Alert.alert('Imported', `Expense recorded in ${chosenAcc?.name || 'Account'}.`);
            }
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to import expense to CleverCash.');
        } finally {
            setIsImportingExpense(false);
        }
    };

    // Unlink / remove imported expense
    const handleUnlinkExpense = (exp: LocalSplitExpense) => {
        Alert.alert(
            'Unlink Expense',
            `Remove "${exp.title}" from your CleverCash personal accounts? The record will remain in this group.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Unlink',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            await unlinkLocalExpenseFromPersonalTx(exp.id);
                            await loadGroupData();
                            if (Platform.OS === 'android') ToastAndroid.show('Unlinked from personal finances.', ToastAndroid.SHORT);
                        } catch (e: any) {
                            Alert.alert('Error', e.message || 'Failed to unlink expense.');
                        }
                    },
                },
            ]
        );
    };

    // Import Single Debt to IOU Account
    const handleImportSingleDebtToIou = async (debt: LocalSimplifiedDebt) => {
        const isReceiving = debt.toIsYou;
        const personName = isReceiving ? debt.fromMemberName : debt.toMemberName;
        const direction = isReceiving ? 'THEY_OWE_YOU' : 'YOU_OWE_THEM';
        if (personalAccounts.length > 0 && direction === 'THEY_OWE_YOU') {
            if (typeof getLocalGroupUnimportedYourShare === 'function') {
                try {
                    const shareInfo = await getLocalGroupUnimportedYourShare(groupId);
                    setUnimportedShareAmount(shareInfo.unimportedShare);
                } catch {
                    // ignore
                }
            }
            setImportIouModalState({
                visible: true,
                debts: [{ personName, amount: debt.amount, direction }],
            });
            return;
        }
        const directionText = isReceiving ? `${personName} owes you` : `You owe ${personName}`;

        Alert.alert(
            'Import to IOU Accounts',
            `Import "${directionText} ${formatAmount(debt.amount)}" into CleverCash IOU Accounts?\n\nThis will create or update ${personName}'s IOU ledger in the main app.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Import to IOU',
                    onPress: async () => {
                        try {
                            const res = await syncGroupBalanceToLocalIou(personName, debt.amount, direction, group?.name || 'CleverSplit');
                            if (res.amountAdded === 0) {
                                if (Platform.OS === 'android') {
                                    ToastAndroid.show(`${personName}'s IOU is already synced and up to date! ✓`, ToastAndroid.SHORT);
                                } else {
                                    Alert.alert('Already Synced', `${personName}'s IOU account in CleverCash is already up to date with this balance.`);
                                }
                            } else {
                                if (Platform.OS === 'android') {
                                    ToastAndroid.show(`Imported to ${personName}'s IOU account! ✅`, ToastAndroid.SHORT);
                                } else {
                                    Alert.alert('Imported to IOU', `${personName}'s IOU account in CleverCash has been updated.`);
                                }
                            }
                            await loadGroupData();
                        } catch (e: any) {
                            Alert.alert('Error', e.message || 'Failed to import to IOU.');
                        }
                    },
                },
            ]
        );
    };

    // Batch Import All Debts Involving You to IOU Accounts
    const handleBatchImportAllDebtsToIou = async () => {
        const yourDebts = simplifiedDebts.filter(d => d.fromIsYou || d.toIsYou);
        if (yourDebts.length === 0) {
            Alert.alert('All Settled', 'There are no pending debts involving you in this group.');
            return;
        }
        const mappedDebts: ImportIouDebtItem[] = yourDebts.map(d => ({
            personName: d.toIsYou ? d.fromMemberName : d.toMemberName,
            amount: d.amount,
            direction: d.toIsYou ? 'THEY_OWE_YOU' : 'YOU_OWE_THEM',
        }));

        if (personalAccounts.length > 0 && mappedDebts.some(d => d.direction === 'THEY_OWE_YOU')) {
            if (typeof getLocalGroupUnimportedYourShare === 'function') {
                try {
                    const shareInfo = await getLocalGroupUnimportedYourShare(groupId);
                    setUnimportedShareAmount(shareInfo.unimportedShare);
                } catch {
                    // ignore
                }
            }
            setImportIouModalState({
                visible: true,
                debts: mappedDebts,
            });
            return;
        }

        Alert.alert(
            'Import All to IOU Accounts',
            `Import all ${yourDebts.length} pending debt(s) into CleverCash IOU Accounts?\n\nBalances with your friends will be synced into your personal IOU ledgers.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Import All',
                    onPress: async () => {
                        try {
                            const res = await syncMultipleGroupBalancesToLocalIou(mappedDebts, group?.name || 'CleverSplit');
                            Alert.alert(
                                'IOUs Imported',
                                `Successfully imported ${res.length} balance(s) to CleverCash IOU Accounts! 🎉`
                            );
                            await loadGroupData();
                        } catch (e: any) {
                            Alert.alert('Error', e.message || 'Failed to import debts.');
                        }
                    },
                },
            ]
        );
    };

    const handleConfirmImportIouModal = async (sourceAccountId: number | null) => {
        const debtsToImport = importIouModalState.debts;
        if (!debtsToImport.length) {
            setImportIouModalState({ visible: false, debts: [] });
            return;
        }
        const grpName = group?.name || 'CleverSplit';
        try {
            if (debtsToImport.length === 1) {
                const d = debtsToImport[0];
                const res = await syncGroupBalanceToLocalIou(
                    d.personName,
                    d.amount,
                    d.direction,
                    grpName,
                    d.direction === 'THEY_OWE_YOU' ? sourceAccountId : null
                );
                setImportIouModalState({ visible: false, debts: [] });
                if (res.amountAdded === 0) {
                    if (Platform.OS === 'android') {
                        ToastAndroid.show(`${d.personName}'s IOU is already synced and up to date! ✓`, ToastAndroid.SHORT);
                    } else {
                        Alert.alert('Already Synced', `${d.personName}'s IOU account in CleverCash is already up to date.`);
                    }
                } else if (Platform.OS === 'android') {
                    ToastAndroid.show(`Imported to ${d.personName}'s IOU account! ✅`, ToastAndroid.SHORT);
                } else {
                    Alert.alert('Imported to IOU', `${d.personName}'s IOU account in CleverCash has been updated.`);
                }
            } else {
                const res = await syncMultipleGroupBalancesToLocalIou(debtsToImport, grpName, sourceAccountId);
                setImportIouModalState({ visible: false, debts: [] });
                Alert.alert('IOUs Imported', `Successfully synced ${res.length} balance(s) into CleverCash! 🎉`);
            }
            await loadGroupData();
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to import IOUs.');
        }
    };

    // Delete Expense with confirmation
    const handleDeleteExpense = (expense: LocalSplitExpense) => {
        Alert.alert(
            'Delete Expense',
            `Delete "${expense.title}"? Any linked personal transaction will also be removed.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                        await deleteLocalExpense(expense.id);
                        await loadGroupData();
                    },
                },
            ]
        );
    };

    // Delete Entire Group
    const handleDeleteGroup = () => {
        Alert.alert(
            'Delete Group',
            `Are you sure you want to delete this group and all its expenses? This cannot be undone.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete Group',
                    style: 'destructive',
                    onPress: async () => {
                        await deleteLocalGroup(groupId);
                        onBack();
                    },
                },
            ]
        );
    };

    return (
        <View style={styles.container}>
            {/* Top Navigation Bar */}
            <View style={styles.topBar}>
                <IconButton
                    icon="arrow-left"
                    size={24}
                    iconColor={colors.text}
                    onPress={onBack}
                />
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ fontSize: 24 }}>{group?.emoji || '👥'}</Text>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.topBarTitle} numberOfLines={1}>
                            {group?.name || 'Local Split Group'}
                        </Text>
                        <Text style={styles.topBarSubtitle}>
                            {group?.is_closed === 1 ? 'Settled & Closed in CleverCash' : `${members.length} friends • Offline Ledger`}
                        </Text>
                    </View>
                </View>
                <TouchableOpacity
                    onPress={() => handleShowMyQr(0)}
                    style={[styles.qrHeaderBtn, { borderColor: isDark ? '#34d399' : '#059669', backgroundColor: isDark ? '#064e3b33' : '#ecfdf5' }]}
                    activeOpacity={0.8}
                >
                    <MaterialCommunityIcons name="qrcode-scan" size={14} color={isDark ? '#34d399' : '#059669'} />
                    <Text style={[styles.qrHeaderBtnText, { color: isDark ? '#34d399' : '#059669' }]}>My QR</Text>
                </TouchableOpacity>
                <IconButton
                    icon="share-variant-outline"
                    size={22}
                    iconColor={colors.primary}
                    onPress={handleShareWhatsApp}
                />
                <IconButton
                    icon="delete-outline"
                    size={22}
                    iconColor="#ef4444"
                    onPress={handleDeleteGroup}
                />
            </View>

            {/* Closed Group Notification Banner */}
            {group?.is_closed === 1 && (
                <View style={styles.closedBanner}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <MaterialCommunityIcons name="lock-check" size={16} color="#ffffff" />
                        <Text style={styles.closedBannerTitle}>GROUP CLOSED & SETTLED</Text>
                    </View>
                    <Text style={styles.closedBannerSubtitle}>
                        {getClosedGroupBannerSubtitle(group, formatAmount)}
                    </Text>
                </View>
            )}

            {/* Hero Summary Card (Tap to view Settle balances) */}
            <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => setActiveTab('settle')}
                style={styles.heroCard}
            >
                <View style={styles.heroRow}>
                    <View>
                        <Text style={styles.heroLabel}>TOTAL SPENT</Text>
                        <Text style={styles.heroSpentValue}>{formatAmount(totalSpent)}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.heroLabel}>YOUR NET</Text>
                        {group?.is_closed === 1 ? (
                            <View style={[styles.balancePill, { backgroundColor: isDark ? '#1e293b' : '#f1f5f9' }]}>
                                <MaterialCommunityIcons name="check-decagram" size={14} color="#10b981" />
                                <Text style={[styles.balancePillText, { color: '#10b981' }]}>
                                    Settled (₹0.00)
                                </Text>
                            </View>
                        ) : yourBalance > 0.01 ? (
                            <View style={[styles.balancePill, { backgroundColor: isDark ? '#132e22' : '#ecfdf5' }]}>
                                <MaterialCommunityIcons name="arrow-bottom-left" size={14} color="#10b981" />
                                <Text style={[styles.balancePillText, { color: '#10b981' }]}>
                                    +{formatAmount(yourBalance)}
                                </Text>
                            </View>
                        ) : yourBalance < -0.01 ? (
                            <View style={[styles.balancePill, { backgroundColor: isDark ? '#3b1c1c' : '#fef2f2' }]}>
                                <MaterialCommunityIcons name="arrow-top-right" size={14} color="#ef4444" />
                                <Text style={[styles.balancePillText, { color: '#ef4444' }]}>
                                    -{formatAmount(Math.abs(yourBalance))}
                                </Text>
                            </View>
                        ) : (
                            <View style={[styles.balancePill, { backgroundColor: isDark ? '#272732' : '#f1f5f9' }]}>
                                <MaterialCommunityIcons name="check-circle-outline" size={14} color="#94a3b8" />
                                <Text style={[styles.balancePillText, { color: colors.textSecondary }]}>
                                    All settled up
                                </Text>
                            </View>
                        )}
                        <Text style={{ fontSize: 10, color: colors.textSecondary, fontWeight: '700', marginTop: 3 }}>
                            Tap for settle →
                        </Text>
                    </View>
                </View>
            </TouchableOpacity>

            {/* Segmented Sub-Tab Switcher */}
            <View style={styles.tabSwitcher}>
                <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setActiveTab('expenses')}
                    style={[styles.tabButton, activeTab === 'expenses' && styles.tabButtonActive]}
                >
                    <MaterialCommunityIcons
                        name="receipt"
                        size={16}
                        color={activeTab === 'expenses' ? colors.primary : colors.textSecondary}
                    />
                    <Text
                        style={[styles.tabButtonText, { flexShrink: 1 }, activeTab === 'expenses' && styles.tabButtonTextActive]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                    >
                        Expenses ({expenses.length})
                    </Text>
                </TouchableOpacity>

                <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setActiveTab('balances')}
                    style={[styles.tabButton, activeTab === 'balances' && styles.tabButtonActive]}
                >
                    <MaterialCommunityIcons
                        name="scale-balance"
                        size={16}
                        color={activeTab === 'balances' ? colors.primary : colors.textSecondary}
                    />
                    <Text
                        style={[styles.tabButtonText, { flexShrink: 1 }, activeTab === 'balances' && styles.tabButtonTextActive]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                    >
                        Balances
                    </Text>
                </TouchableOpacity>

                <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setActiveTab('settle')}
                    style={[
                        styles.tabButton,
                        activeTab === 'settle' && styles.tabButtonActive,
                        styles.settleTabHighlight,
                    ]}
                >
                    <MaterialCommunityIcons
                        name="handshake-outline"
                        size={16}
                        color={activeTab === 'settle' ? colors.primary : colors.textSecondary}
                    />
                    <Text
                        style={[
                            styles.tabButtonText,
                            { flexShrink: 1 },
                            activeTab === 'settle' && styles.tabButtonTextActive,
                        ]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                    >
                        Settle
                    </Text>
                </TouchableOpacity>
            </View>

            {/* TAB CONTENTS */}
            {loading ? (
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                    <ActivityIndicator size="large" color={colors.primary} />
                </View>
            ) : activeTab === 'expenses' ? (
                /* ─── TAB 1: EXPENSES LIST ────────────────────────────── */
                <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                    {expenses.length === 0 ? (
                        <View style={styles.emptyState}>
                            <MaterialCommunityIcons name="receipt-text-outline" size={54} color={colors.border} />
                            <Text style={styles.emptyTitle}>No Expenses Yet</Text>
                            <Text style={styles.emptySubtitle}>
                                Tap + to add an expense.
                            </Text>
                        </View>
                    ) : (
                        expenses.map((exp) => (
                            <View key={exp.id} style={styles.expenseCard}>
                                <View style={styles.expenseHeaderRow}>
                                    <View style={styles.expenseLeft}>
                                        {(() => {
                                            const meta = getCategoryMeta(exp.category || 'Food & Dining', exp.category_icon, exp.category_color);
                                            return (
                                                <View style={{
                                                    width: 36,
                                                    height: 36,
                                                    borderRadius: 18,
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    backgroundColor: (meta.color || colors.primary) + (isDark ? '30' : '18'),
                                                }}>
                                                    <CategoryIcon icon={meta.icon} size={20} color={meta.color || colors.primary} />
                                                </View>
                                            );
                                        })()}
                                        <View style={{ flex: 1, marginLeft: 10 }}>
                                            <Text style={styles.expenseTitle}>{exp.title}</Text>
                                            <Text style={styles.expenseMeta}>
                                                {formatTxDateTime(exp.date)} • Paid by <Text style={{ fontWeight: '700', color: colors.text }}>{exp.paid_by_member_name}</Text>
                                            </Text>
                                        </View>
                                    </View>
                                    <View style={{ alignItems: 'flex-end' }}>
                                        <Text style={styles.expenseAmount}>{formatAmount(exp.amount)}</Text>
                                        {exp.linked_transaction_id ? (
                                            <TouchableOpacity
                                                activeOpacity={0.7}
                                                onPress={() => handleUnlinkExpense(exp)}
                                                style={[styles.linkedBadge, { backgroundColor: isDark ? '#1e1b4b' : '#e0e7ff' }]}
                                            >
                                                <MaterialCommunityIcons name="link-variant" size={10} color="#6366f1" />
                                                <Text style={[styles.linkedBadgeText, { color: '#6366f1' }]}>In Personal ✕</Text>
                                            </TouchableOpacity>
                                        ) : group?.is_closed !== 1 ? (
                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                onPress={() => handleOpenImportExpenseModal(exp)}
                                                style={[styles.importExpensePill, { backgroundColor: isDark ? '#27273a' : '#f1f5f9' }]}
                                            >
                                                <MaterialCommunityIcons name="wallet-plus-outline" size={12} color={colors.primary} />
                                                <Text style={[styles.importExpensePillText, { color: colors.primary }]}>Import</Text>
                                            </TouchableOpacity>
                                        ) : null}
                                    </View>
                                    <IconButton
                                        icon="whatsapp"
                                        size={18}
                                        iconColor="#25D366"
                                        onPress={() => handleShareSingleExpense(exp)}
                                        style={{ margin: 0 }}
                                    />
                                    {group?.is_closed !== 1 && (
                                        <IconButton
                                            icon="delete-outline"
                                            size={18}
                                            iconColor={colors.textSecondary}
                                            onPress={() => handleDeleteExpense(exp)}
                                            style={{ margin: 0 }}
                                        />
                                    )}
                                </View>

                                {/* Split Breakdown Preview */}
                                {exp.splits && exp.splits.length > 0 ? (
                                    <View style={styles.splitChipsContainer}>
                                        {exp.splits.map((s, idx) => (
                                            <View key={idx} style={styles.splitChip}>
                                                <Text style={styles.splitChipName}>{s.member_name}:</Text>
                                                <Text style={styles.splitChipAmount}>{formatAmount(s.owed_amount)}</Text>
                                            </View>
                                        ))}
                                    </View>
                                ) : null}
                            </View>
                        ))
                    )}
                </ScrollView>
            ) : activeTab === 'balances' ? (
                /* ─── TAB 2: BALANCES LIST ────────────────────────────── */
                <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                    <Text style={styles.sectionHeaderTitle}>MEMBER BALANCES</Text>
                    {memberBalances.map((mb) => (
                        <View key={mb.memberId} style={styles.balanceCard}>
                            <View style={[styles.avatarCircle, { backgroundColor: mb.avatarColor || colors.primary }]}>
                                <Text style={styles.avatarInitial}>{mb.name[0]?.toUpperCase() || '?'}</Text>
                            </View>
                            <View style={{ flex: 1, marginLeft: 12 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <Text style={styles.memberName}>{mb.name}</Text>
                                    {mb.isYou ? (
                                        <View style={styles.youBadge}>
                                            <Text style={styles.youBadgeText}>YOU</Text>
                                        </View>
                                    ) : null}
                                </View>
                                <Text style={styles.memberSubText}>
                                    Paid: {formatAmount(mb.totalPaid)} • Consumed: {formatAmount(mb.totalOwed)}
                                </Text>
                            </View>
                            <View style={{ alignItems: 'flex-end' }}>
                                {mb.netBalance > 0.01 ? (
                                    <>
                                        <Text style={[styles.netBalanceText, { color: '#10b981' }]}>
                                            +{formatAmount(mb.netBalance)}
                                        </Text>
                                        {mb.isYou ? (
                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                onPress={() => handleShowMyQr(mb.netBalance)}
                                                style={[styles.showMyQrPill, { backgroundColor: isDark ? '#064e3b' : '#ecfdf5', borderColor: isDark ? '#10b981' : '#059669' }]}
                                            >
                                                <MaterialCommunityIcons name="qrcode-scan" size={11} color={isDark ? '#34d399' : '#059669'} />
                                                <Text style={[styles.showMyQrPillText, { color: isDark ? '#34d399' : '#059669' }]}>
                                                    My QR
                                                </Text>
                                            </TouchableOpacity>
                                        ) : null}
                                    </>
                                ) : mb.netBalance < -0.01 ? (
                                    <Text style={[styles.netBalanceText, { color: '#ef4444' }]}>
                                        -{formatAmount(Math.abs(mb.netBalance))}
                                    </Text>
                                ) : (
                                    <Text style={[styles.netBalanceText, { color: colors.textSecondary }]}>
                                        Settled
                                    </Text>
                                )}
                            </View>
                        </View>
                    ))}

                    {group?.is_closed !== 1 && (
                        <Button
                            mode="outlined"
                            icon="account-plus-outline"
                            onPress={() => setShowAddMemberModal(true)}
                            textColor={colors.primary}
                            style={{ marginTop: 16, borderColor: colors.border, borderRadius: 14 }}
                        >
                            Add Member
                        </Button>
                    )}
                </ScrollView>
            ) : (
                /* ─── TAB 3: SHOW FRIENDS / SETTLE (THE PRESENTATION MODE) ─ */
                <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

                    {/* Quick Import Toolbar */}
                    {group?.is_closed !== 1 && (simplifiedDebts.some(d => d.fromIsYou || d.toIsYou) || yourBalance !== 0) && (
                        <View style={styles.iouQuickSyncBar}>
                            <View style={{ flex: 1, paddingRight: 8 }}>
                                <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>
                                    Sync to CleverCash Main App
                                </Text>
                                <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 1 }}>
                                    Import balances to IOUs or export your share
                                </Text>
                            </View>
                            <View style={{ flexDirection: 'row', gap: 6 }}>
                                {simplifiedDebts.some(d => d.fromIsYou || d.toIsYou) && (
                                    <TouchableOpacity
                                        style={[styles.quickImportPill, { backgroundColor: '#6366f1' }]}
                                        onPress={handleBatchImportAllDebtsToIou}
                                        activeOpacity={0.8}
                                    >
                                        <MaterialCommunityIcons name="account-multiple-plus-outline" size={13} color="#ffffff" />
                                        <Text style={{ color: '#ffffff', fontSize: 11, fontWeight: '800' }}>Import IOUs</Text>
                                    </TouchableOpacity>
                                )}
                                <TouchableOpacity
                                    style={[styles.quickImportPill, { backgroundColor: colors.primary }]}
                                    onPress={handleOpenCloseGroupModal}
                                    activeOpacity={0.8}
                                >
                                    <MaterialCommunityIcons name="wallet-plus-outline" size={13} color="#ffffff" />
                                    <Text style={{ color: '#ffffff', fontSize: 11, fontWeight: '800' }}>Export Share</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    )}

                    {group?.is_closed === 1 ? (
                        <View style={styles.closedInfoCard}>
                            <MaterialCommunityIcons name="check-decagram" size={54} color="#10b981" />
                            <Text style={styles.closedInfoCardTitle}>Group Closed & Settled</Text>
                            <Text style={styles.closedInfoCardSubtitle}>
                                {getClosedGroupArchiveCardSubtitle(group)}
                            </Text>
                        </View>
                    ) : simplifiedDebts.length === 0 ? (
                        <View style={[styles.emptyState, { marginTop: 40 }]}>
                            <MaterialCommunityIcons name="check-decagram" size={64} color="#10b981" />
                            <Text style={[styles.emptyTitle, { color: '#10b981' }]}>All Debts Fully Settled! 🎉</Text>
                            <Text style={styles.emptySubtitle}>
                                Everyone has paid their fair share. No pending transactions.
                            </Text>
                        </View>
                    ) : (
                        simplifiedDebts.map((debt, index) => {
                            const isReceiving = debt.toIsYou;
                            const isPaying = debt.fromIsYou;

                            return (
                                <View
                                    key={index}
                                    style={[
                                        styles.debtCard,
                                        isReceiving && styles.debtCardReceiving,
                                        isPaying && styles.debtCardPaying,
                                    ]}
                                >
                                    <View style={styles.debtHeaderRow}>
                                        <View style={{ flex: 1 }}>
                                            <Text style={styles.debtWhoText}>
                                                <Text style={{ fontWeight: '900', color: colors.text }}>
                                                    {debt.fromIsYou ? 'You' : debt.fromMemberName}
                                                </Text>
                                                {' '}pays{' '}
                                                <Text style={{ fontWeight: '900', color: colors.text }}>
                                                    {debt.toIsYou ? 'You' : debt.toMemberName}
                                                </Text>
                                            </Text>
                                            {isReceiving ? (
                                                <Text style={{ fontSize: 11, color: '#10b981', fontWeight: '700', marginTop: 2 }}>
                                                    Owes you
                                                </Text>
                                            ) : isPaying ? (
                                                <Text style={{ fontSize: 11, color: '#ef4444', fontWeight: '700', marginTop: 2 }}>
                                                    You owe
                                                </Text>
                                            ) : null}
                                        </View>
                                        <Text style={[styles.debtAmount, isReceiving && { color: '#10b981' }]}>
                                            {formatAmount(debt.amount)}
                                        </Text>
                                    </View>

                                    {/* Action Buttons for this debt */}
                                    <View style={styles.debtActionsRow}>
                                        {isReceiving ? (
                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                onPress={() => handleOpenQrForDebt(debt)}
                                                style={[styles.debtActionButton, { backgroundColor: '#10b981' }]}
                                            >
                                                <MaterialCommunityIcons name="qrcode-scan" size={16} color="#ffffff" />
                                                <Text style={styles.debtActionTextLight}>Show QR</Text>
                                            </TouchableOpacity>
                                        ) : isPaying && debt.toUpiId ? (
                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                onPress={() => handlePayViaUpiApp(debt)}
                                                style={[styles.debtActionButton, { backgroundColor: '#6366f1' }]}
                                            >
                                                <MaterialCommunityIcons name="lightning-bolt" size={16} color="#ffffff" />
                                                <Text style={styles.debtActionTextLight}>Pay via UPI</Text>
                                            </TouchableOpacity>
                                        ) : null}

                                        <TouchableOpacity
                                            activeOpacity={0.8}
                                            onPress={() => handleInitiateSettle(debt)}
                                            style={[styles.debtActionButton, { backgroundColor: isDark ? '#272732' : '#f1f5f9' }]}
                                        >
                                            <MaterialCommunityIcons name="check-circle" size={16} color={colors.text} />
                                            <Text style={[styles.debtActionTextDark, { color: colors.text }]}>
                                                Mark Paid
                                            </Text>
                                        </TouchableOpacity>

                                        {(isReceiving || isPaying) && group?.is_closed !== 1 && (
                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                onPress={() => handleImportSingleDebtToIou(debt)}
                                                style={[styles.debtActionButton, { backgroundColor: isDark ? '#312e81' : '#e0e7ff' }]}
                                            >
                                                <MaterialCommunityIcons name="account-arrow-right-outline" size={16} color="#6366f1" />
                                                <Text style={[styles.debtActionTextDark, { color: '#6366f1', fontWeight: '800' }]}>
                                                    Import IOU
                                                </Text>
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                </View>
                            );
                        })
                    )}

                    {/* Final Settlement & Close Group Button */}
                    {group?.is_closed !== 1 && (
                        <TouchableOpacity
                            activeOpacity={0.85}
                            onPress={handleOpenCloseGroupModal}
                            style={styles.closeGroupBtn}
                        >
                            <MaterialCommunityIcons name="lock-check" size={20} color="#ffffff" />
                            <Text style={styles.closeGroupBtnText}>Everything Settled • Close Group</Text>
                        </TouchableOpacity>
                    )}

                    {/* Big Share to WhatsApp Button */}
                    <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={handleShareWhatsApp}
                        style={styles.whatsAppShareBtn}
                    >
                        <MaterialCommunityIcons name="whatsapp" size={24} color="#ffffff" />
                        <Text style={styles.whatsAppShareBtnText}>Share on WhatsApp</Text>
                    </TouchableOpacity>
                </ScrollView>
            )}

            {/* Floating Action Button: Add Expense (shown on expenses tab) */}
            {activeTab === 'expenses' && group?.is_closed !== 1 ? (
                <FAB
                    icon="plus"
                    label="Add Expense"
                    style={[styles.fab, { backgroundColor: colors.fabBg }]}
                    color={colors.fabIcon}
                    onPress={() => setShowAddExpenseModal(true)}
                />
            ) : null}

            {/* ─── MODAL 1: ADD EXPENSE ──────────────────────────────── */}
            <AddExpenseModal
                visible={showAddExpenseModal}
                onClose={() => setShowAddExpenseModal(false)}
                groupId={groupId}
                members={members}
                personalAccounts={personalAccounts}
                personalCategories={personalCategories}
                onExpenseAdded={loadGroupData}
            />

            {/* ─── MODAL 2: ADD FRIEND ───────────────────────────────── */}
            <AddMemberModal
                visible={showAddMemberModal}
                onClose={() => setShowAddMemberModal(false)}
                groupId={groupId}
                onMemberAdded={loadGroupData}
            />

            {/* ─── MODAL 3: RECORD SETTLEMENT ────────────────────────── */}
            <Modal
                visible={showSettlementModal}
                transparent
                animationType="slide"
                onRequestClose={() => setShowSettlementModal(false)}
            >
                <KeyboardModalContainer
                    active={showSettlementModal}
                    style={styles.modalOverlay}
                >
                    <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Record Settlement</Text>
                            <IconButton icon="close" size={20} onPress={() => setShowSettlementModal(false)} />
                        </View>

                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            contentContainerStyle={{ paddingBottom: 20 }}
                        >
                            <Text style={styles.inputLabel}>AMOUNT SETTLED</Text>
                            <TextInput
                                style={[styles.textInput, { color: colors.text, borderColor: colors.border }]}
                                keyboardType="numeric"
                                defaultValue={settleAmount}
                                onChangeText={setSettleAmount}
                                autoCorrect={false}
                                spellCheck={false}
                                placeholder="0.00"
                                placeholderTextColor={colors.textSecondary}
                            />

                            <Text style={styles.inputLabel}>PAYMENT METHOD</Text>
                            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
                                {(['CASH', 'UPI', 'OTHER'] as const).map(m => (
                                    <TouchableOpacity
                                        key={m}
                                        activeOpacity={0.8}
                                        onPress={() => setSettleMethod(m)}
                                        style={[
                                            styles.methodPill,
                                            settleMethod === m && { backgroundColor: colors.primary },
                                        ]}
                                    >
                                        <Text style={[
                                            styles.methodPillText,
                                            settleMethod === m ? { color: '#ffffff', fontWeight: '800' } : { color: colors.textSecondary },
                                        ]}>
                                            {m}
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                            </View>

                            {settleMethod === 'UPI' ? (
                                <TouchableOpacity
                                    activeOpacity={0.8}
                                    onPress={() => {
                                        const amt = parseFloat(settleAmount) || 0;
                                        const payee = members.find(m => m.id === settlePayeeId);
                                        const upi = payee?.upi_id || (payee?.is_you === 1 ? (userUpiId || youMember?.upi_id) : '') || '';
                                        setQrModalData({
                                            visible: true,
                                            upiId: upi,
                                            amount: amt,
                                            payeeName: payee?.name || 'Receiver',
                                        });
                                    }}
                                    style={[styles.showQrInSettleBtn, { borderColor: colors.primary, backgroundColor: isDark ? '#272732' : '#f8fafc' }]}
                                >
                                    <MaterialCommunityIcons name="qrcode-scan" size={16} color={colors.primary} />
                                    <Text style={[styles.showQrInSettleBtnText, { color: colors.primary }]}>
                                        Show UPI QR Code
                                    </Text>
                                </TouchableOpacity>
                            ) : null}

                            {/* Optional Mid-way Personal Finance Integration */}
                            {personalAccounts.length > 0 && (settlePayerId === youMember?.id || settlePayeeId === youMember?.id) && (
                                <View style={styles.personalIntegrationCard}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <View style={{ flex: 1, paddingRight: 12 }}>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                                <MaterialCommunityIcons name="wallet-outline" size={18} color="#6366f1" />
                                                <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>
                                                    {settlePayerId === youMember?.id ? 'Pay from Personal Account' : 'Deposit into Personal Account'}
                                                </Text>
                                            </View>
                                            <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                                                {!settleLinkAccount
                                                    ? 'Personal bank & cash accounts will NOT be affected'
                                                    : settlePayerId === youMember?.id
                                                        ? 'Record money sent from your bank/cash account'
                                                        : 'Record money received into your bank/cash account'}
                                            </Text>
                                        </View>
                                        <NativeSwitch
                                            testID="settle-link-account-switch"
                                            value={settleLinkAccount}
                                            onValueChange={setSettleLinkAccount}
                                            color={colors.primary}
                                        />
                                    </View>

                                    {settleLinkAccount && (
                                        <View style={{ marginTop: 12 }}>
                                            <Text style={styles.inputLabel}>CHOOSE ACCOUNT</Text>
                                            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                                <View style={{ flexDirection: 'row', gap: 8 }}>
                                                    {personalAccounts.map(acc => (
                                                        <TouchableOpacity
                                                            key={acc.id}
                                                            onPress={() => setSettleAccountId(acc.id)}
                                                            style={[
                                                                styles.accPill,
                                                                settleAccountId === acc.id && { backgroundColor: '#6366f1', borderColor: '#6366f1' },
                                                            ]}
                                                        >
                                                            <Text style={[
                                                                styles.accPillText,
                                                                settleAccountId === acc.id ? { color: '#ffffff', fontWeight: '800' } : { color: colors.text },
                                                            ]}>
                                                                {acc.name}
                                                            </Text>
                                                        </TouchableOpacity>
                                                    ))}
                                                </View>
                                            </ScrollView>
                                        </View>
                                    )}
                                </View>
                            )}

                            <Button
                                mode="contained"
                                onPress={handleSubmitSettlement}
                                style={{ backgroundColor: colors.primary, borderRadius: 14, marginTop: 12 }}
                            >
                                Confirm Settlement
                            </Button>
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {/* ─── MODAL 4: UPI QR CODE DISPLAY ──────────────────────── */}
            <UpiQrDisplayModal
                visible={qrModalData.visible}
                onClose={() => setQrModalData(prev => ({ ...prev, visible: false }))}
                upiId={qrModalData.upiId}
                amount={qrModalData.amount}
                payeeName={qrModalData.payeeName}
                groupName={group?.name}
                currencySymbol={currencySymbol}
                onSaveUpiId={async (newUpi) => {
                    await updateYourUpiToAllGroups(newUpi);
                    await loadGroupData();
                }}
                onOpenProfile={onOpenProfile}
            />

            {/* ─── MODAL 5: FINALIZE & CLOSE GROUP ───────────────────── */}
            <Modal
                visible={showCloseGroupModal}
                transparent
                animationType="slide"
                onRequestClose={() => !isClosingGroup && setShowCloseGroupModal(false)}
            >
                <KeyboardModalContainer
                    active={showCloseGroupModal}
                    style={styles.modalOverlay}
                >
                    <View style={[styles.modalCard, { backgroundColor: colors.card, maxHeight: '90%' }]}>
                        <View style={styles.modalHeader}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                <MaterialCommunityIcons name="lock-check" size={24} color="#6366f1" />
                                <Text style={styles.modalTitle}>Finalize & Settle Group</Text>
                            </View>
                            <IconButton
                                icon="close"
                                size={20}
                                disabled={isClosingGroup}
                                onPress={() => setShowCloseGroupModal(false)}
                            />
                        </View>

                        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
                            <View style={[styles.closeSummaryBox, { backgroundColor: colors.surfaceVariant }]}>
                                <Text style={{ fontSize: 13, color: colors.textSecondary, fontWeight: '700' }}>
                                    YOUR CONSUMED FAIR SHARE
                                </Text>
                                <Text style={{ fontSize: 28, fontWeight: '900', color: colors.text, marginTop: 4 }}>
                                    {formatAmount(yourShareAmount)}
                                </Text>
                                <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 4 }}>
                                    Total group spend: {formatAmount(totalSpent)} across {expenses.length} expenses
                                </Text>
                                {alreadyImportedShareAmount > 0 && (
                                    <View style={{ marginTop: 6, paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6, backgroundColor: isDark ? 'rgba(99,102,241,0.2)' : '#e0e7ff', alignSelf: 'flex-start' }}>
                                        <Text style={{ fontSize: 11, color: colors.primary, fontWeight: '700' }}>
                                            • {formatAmount(alreadyImportedShareAmount)} already imported previously
                                        </Text>
                                    </View>
                                )}
                            </View>

                            {/* Section 1: Export Personal Expense & Lent IOU Transfers */}
                            {shouldShowAccountSectionInCloseModal && (
                                <View style={[styles.personalIntegrationCard, { marginTop: 14 }]}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <View style={{ flex: 1, paddingRight: 10 }}>
                                            <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>
                                                {closePlanPreview.lentBankOutflow > 0 || Math.abs(closePlanPreview.reimbursementAdjustment) > 0.01
                                                    ? 'Sync Group Payments with Account'
                                                    : 'Record Share as Expense'}
                                            </Text>
                                            <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                                                {getCloseGroupModalAccountSubtitle({
                                                    closeRecordExpense,
                                                    netBankExpenseAmount: netBankExpenseAmountInCloseModal,
                                                    unimportedShareAmount,
                                                    totalLentBankOutflow: closePlanPreview.lentBankOutflow,
                                                    reimbursementAdjustment: closePlanPreview.reimbursementAdjustment,
                                                    formatAmount,
                                                })}
                                            </Text>
                                        </View>
                                        <NativeSwitch
                                            value={closeRecordExpense}
                                            onValueChange={setCloseRecordExpense}
                                            color={colors.primary}
                                            disabled={isClosingGroup || !hasPersonalAccountImpactInCloseModal}
                                            testID="close-record-expense-switch"
                                        />
                                    </View>

                                    {closeRecordExpense && closeImportIous && totalYouOweInCloseModal > 0 && (
                                        <View style={{ marginTop: 8, padding: 8, borderRadius: 8, backgroundColor: isDark ? '#1a1a24' : '#f1f5f9' }}>
                                            <Text style={{ fontSize: 11, color: colors.textSecondary, lineHeight: 15 }}>
                                                💡 {formatAmount(totalYouOweInCloseModal)} is captured in your IOU accounts as debts you owe friends. Direct bank deduction is reduced to {formatAmount(netBankExpenseAmountInCloseModal)} to prevent double expense exports.
                                            </Text>
                                        </View>
                                    )}

                                    {closeRecordExpense && (closePlanPreview.lentBankOutflow > 0.01 || Math.abs(closePlanPreview.reimbursementAdjustment) > 0.01) && (
                                        <View style={{ marginTop: 8, padding: 8, borderRadius: 8, backgroundColor: isDark ? '#1a1a24' : '#f1f5f9' }}>
                                            <Text style={{ fontSize: 11, color: colors.textSecondary, lineHeight: 15 }}>
                                                💡 {closePlanPreview.lentBankOutflow > 0.01
                                                    ? `Includes ${formatAmount(closePlanPreview.lentBankOutflow)} transferred to friend IOU account(s) so what you paid is properly deducted until they settle.`
                                                    : `Reconciles ${formatAmount(Math.abs(closePlanPreview.reimbursementAdjustment))} with previously linked group transactions.`}
                                            </Text>
                                        </View>
                                    )}

                                    {closeRecordExpense && hasPersonalAccountImpactInCloseModal && (
                                        <View style={{ marginTop: 12 }}>
                                            <Text style={styles.inputLabel}>CHOOSE ACCOUNT</Text>
                                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                                                <View style={{ flexDirection: 'row', gap: 8 }}>
                                                    {personalAccounts.map(acc => (
                                                        <TouchableOpacity
                                                            key={acc.id}
                                                            onPress={() => setCloseAccountId(acc.id)}
                                                            style={[
                                                                styles.accPill,
                                                                closeAccountId === acc.id && { backgroundColor: '#6366f1', borderColor: '#6366f1' },
                                                            ]}
                                                        >
                                                            <Text style={[
                                                                styles.accPillText,
                                                                closeAccountId === acc.id ? { color: '#ffffff', fontWeight: '800' } : { color: colors.text },
                                                            ]}>
                                                                {acc.name}
                                                            </Text>
                                                        </TouchableOpacity>
                                                    ))}
                                                </View>
                                            </ScrollView>

                                            {personalCategories.length > 0 && (
                                                <>
                                                    <Text style={styles.inputLabel}>EXPENSE CATEGORY</Text>
                                                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                                        <View style={{ flexDirection: 'row', gap: 8 }}>
                                                            {personalCategories.map(cat => (
                                                                <TouchableOpacity
                                                                    key={cat.id}
                                                                    onPress={() => setCloseCategoryId(cat.id)}
                                                                    style={[
                                                                        styles.accPill,
                                                                        closeCategoryId === cat.id && { backgroundColor: '#6366f1', borderColor: '#6366f1' },
                                                                    ]}
                                                                >
                                                                    <Text style={[
                                                                        styles.accPillText,
                                                                        closeCategoryId === cat.id ? { color: '#ffffff', fontWeight: '800' } : { color: colors.text },
                                                                    ]}>
                                                                        {cat.name}
                                                                    </Text>
                                                                </TouchableOpacity>
                                                            ))}
                                                        </View>
                                                    </ScrollView>
                                                </>
                                            )}
                                        </View>
                                    )}
                                </View>
                            )}

                            {/* Section 2: Unsettled Debts to IOUs */}
                            {simplifiedDebts.filter(d => d.fromIsYou || d.toIsYou).length > 0 ? (
                                <View style={[styles.personalIntegrationCard, { marginTop: 14 }]}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <View style={{ flex: 1, paddingRight: 10 }}>
                                            <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>
                                                Import Unsettled Debts as IOUs
                                            </Text>
                                            <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                                                Track remaining balances with friends in CleverCash IOU Accounts
                                            </Text>
                                        </View>
                                        <NativeSwitch
                                            value={closeImportIous}
                                            onValueChange={setCloseImportIous}
                                            color={colors.primary}
                                            disabled={isClosingGroup}
                                            testID="close-import-ious-switch"
                                        />
                                    </View>

                                    {closeImportIous && (
                                        <View style={{ marginTop: 12, gap: 6 }}>
                                            {simplifiedDebts.filter(d => d.fromIsYou || d.toIsYou).map((debt, idx) => (
                                                <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 }}>
                                                    <Text style={{ fontSize: 12, color: colors.text }}>
                                                        {debt.toIsYou ? `• ${debt.fromMemberName} owes you` : `• You owe ${debt.toMemberName}`}
                                                    </Text>
                                                    <Text style={{ fontSize: 12, fontWeight: '800', color: debt.toIsYou ? '#10b981' : '#ef4444' }}>
                                                        {formatAmount(debt.amount)}
                                                    </Text>
                                                </View>
                                            ))}
                                        </View>
                                    )}
                                </View>
                            ) : (
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14, paddingHorizontal: 4 }}>
                                    <MaterialCommunityIcons name="check-circle" size={16} color="#10b981" />
                                    <Text style={{ fontSize: 12, color: '#10b981', fontWeight: '700' }}>
                                        All peer balances are fully settled ({formatAmount(0)} pending)
                                    </Text>
                                </View>
                            )}

                            {/* Warning note */}
                            <View style={{ flexDirection: 'row', gap: 8, marginTop: 16, padding: 12, borderRadius: 12, backgroundColor: isDark ? '#1e1e2d' : '#f8fafc', borderWidth: 1, borderColor: colors.border }}>
                                <MaterialCommunityIcons name="shield-lock-outline" size={20} color="#6366f1" />
                                <Text style={{ flex: 1, fontSize: 11, color: colors.textSecondary, lineHeight: 16 }}>
                                    Closing this group locks it permanently and resets the active group balance to {formatAmount(0)}. This restricts multiple imports and prevents recurrent IOUs.
                                </Text>
                            </View>

                            <Button
                                mode="contained"
                                onPress={handleConfirmCloseGroup}
                                loading={isClosingGroup}
                                disabled={isClosingGroup}
                                style={{ backgroundColor: '#4338ca', borderRadius: 14, marginTop: 16 }}
                            >
                                {getCloseGroupConfirmButtonLabel({
                                    recordExpense: closeRecordExpense,
                                    netBankExpenseAmount: netBankExpenseAmountInCloseModal,
                                    lentBankOutflow: closePlanPreview.lentBankOutflow,
                                    reimbursementAdjustment: closePlanPreview.reimbursementAdjustment,
                                    importUnsettledIous: closeImportIous,
                                    unsettledDebtsCount: simplifiedDebts.filter(d => d.fromIsYou || d.toIsYou).length,
                                })}
                            </Button>
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {/* ─── MODAL 6: IMPORT INDIVIDUAL EXPENSE TO CLEVERCASH ────── */}
            <Modal
                visible={importExpenseModal.visible}
                transparent
                animationType="slide"
                onRequestClose={() => !isImportingExpense && setImportExpenseModal(prev => ({ ...prev, visible: false }))}
            >
                <KeyboardModalContainer
                    active={importExpenseModal.visible}
                    style={styles.modalOverlay}
                >
                    <View style={[styles.modalCard, { backgroundColor: colors.card, maxHeight: '90%' }]}>
                        <View style={styles.modalHeader}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                <MaterialCommunityIcons name="wallet-plus" size={22} color={colors.primary} />
                                <Text style={styles.modalTitle}>Import to CleverCash</Text>
                            </View>
                            <IconButton
                                icon="close"
                                size={20}
                                disabled={isImportingExpense}
                                onPress={() => setImportExpenseModal(prev => ({ ...prev, visible: false }))}
                            />
                        </View>

                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            contentContainerStyle={{ paddingBottom: 24 }}
                        >
                            {importExpenseModal.expense && (() => {
                                const exp = importExpenseModal.expense;
                                const youSplit = exp.splits?.find(s => {
                                    const m = members.find(mem => mem.id === s.member_id);
                                    return m?.is_you === 1;
                                });
                                const yourShare = youSplit ? youSplit.owed_amount : (exp.amount / Math.max(exp.splits?.length || 1, 1));

                                return (
                                    <>
                                        <Text style={styles.inputLabel}>IMPORT AMOUNT OPTION</Text>
                                        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                onPress={() => setImportExpenseModal(prev => ({
                                                    ...prev,
                                                    mode: 'SHARE_ONLY',
                                                    amount: yourShare > 0 ? yourShare.toFixed(2) : exp.amount.toFixed(2),
                                                }))}
                                                style={[
                                                    styles.modePill,
                                                    importExpenseModal.mode === 'SHARE_ONLY' && { backgroundColor: '#6366f1' },
                                                ]}
                                            >
                                                <Text style={{
                                                    fontSize: 11,
                                                    fontWeight: '800',
                                                    color: importExpenseModal.mode === 'SHARE_ONLY' ? '#ffffff' : colors.text,
                                                }}>
                                                    My Share ({formatAmount(yourShare)})
                                                </Text>
                                            </TouchableOpacity>

                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                onPress={() => setImportExpenseModal(prev => ({
                                                    ...prev,
                                                    mode: 'FULL_AMOUNT',
                                                    amount: exp.amount.toFixed(2),
                                                }))}
                                                style={[
                                                    styles.modePill,
                                                    importExpenseModal.mode === 'FULL_AMOUNT' && { backgroundColor: '#6366f1' },
                                                ]}
                                            >
                                                <Text style={{
                                                    fontSize: 11,
                                                    fontWeight: '800',
                                                    color: importExpenseModal.mode === 'FULL_AMOUNT' ? '#ffffff' : colors.text,
                                                }}>
                                                    Full Bill Paid ({formatAmount(exp.amount)})
                                                </Text>
                                            </TouchableOpacity>
                                        </View>
                                        {youMember && exp.paid_by_member_id === youMember.id && (
                                            <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: -8, marginBottom: 12 }}>
                                                {importExpenseModal.mode === 'FULL_AMOUNT'
                                                    ? `Deducts the full ${formatAmount(exp.amount)} you paid from your account; group close will reconcile repayments.`
                                                    : `Records only your ${formatAmount(yourShare)} consumed share right now.`}
                                            </Text>
                                        )}

                                        <Text style={styles.inputLabel}>AMOUNT ({currencySymbol})</Text>
                                        <TextInput
                                            style={[styles.textInput, { color: colors.text, borderColor: colors.border, fontSize: 18, fontWeight: '800' }]}
                                            keyboardType="numeric"
                                            value={importExpenseModal.amount}
                                            onChangeText={t => setImportExpenseModal(prev => ({ ...prev, amount: t }))}
                                            autoCorrect={false}
                                            spellCheck={false}
                                        />

                                        <Text style={styles.inputLabel}>PAY FROM ACCOUNT</Text>
                                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                                {personalAccounts.map(acc => (
                                                    <TouchableOpacity
                                                        key={acc.id}
                                                        onPress={() => setImportExpenseModal(prev => ({ ...prev, accountId: acc.id }))}
                                                        style={[
                                                            styles.accPill,
                                                            importExpenseModal.accountId === acc.id && { backgroundColor: '#6366f1', borderColor: '#6366f1' },
                                                        ]}
                                                    >
                                                        <Text style={[
                                                            styles.accPillText,
                                                            importExpenseModal.accountId === acc.id ? { color: '#ffffff', fontWeight: '800' } : { color: colors.text },
                                                        ]}>
                                                            {acc.name}
                                                        </Text>
                                                    </TouchableOpacity>
                                                ))}
                                            </View>
                                        </ScrollView>

                                        <Text style={styles.inputLabel}>EXPENSE CATEGORY</Text>
                                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                                {personalCategories.map(cat => (
                                                    <TouchableOpacity
                                                        key={cat.id}
                                                        onPress={() => setImportExpenseModal(prev => ({ ...prev, categoryId: cat.id }))}
                                                        style={[
                                                            styles.accPill,
                                                            importExpenseModal.categoryId === cat.id && { backgroundColor: '#6366f1', borderColor: '#6366f1' },
                                                        ]}
                                                    >
                                                        <Text style={[
                                                            styles.accPillText,
                                                            importExpenseModal.categoryId === cat.id ? { color: '#ffffff', fontWeight: '800' } : { color: colors.text },
                                                        ]}>
                                                            {cat.name}
                                                        </Text>
                                                    </TouchableOpacity>
                                                ))}
                                            </View>
                                        </ScrollView>

                                        <Text style={styles.inputLabel}>TRANSACTION TITLE</Text>
                                        <TextInput
                                            style={[styles.textInput, { color: colors.text, borderColor: colors.border }]}
                                            value={importExpenseModal.title}
                                            onChangeText={t => setImportExpenseModal(prev => ({ ...prev, title: t }))}
                                            autoCorrect={false}
                                            spellCheck={false}
                                        />

                                        <Button
                                            mode="contained"
                                            onPress={handleConfirmImportExpense}
                                            loading={isImportingExpense}
                                            disabled={isImportingExpense}
                                            style={{ backgroundColor: colors.primary, borderRadius: 14, marginTop: 16 }}
                                        >
                                            Confirm & Record Expense
                                        </Button>
                                    </>
                                );
                            })()}
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>

            <ImportIouModal
                visible={importIouModalState.visible}
                debts={importIouModalState.debts}
                personalAccounts={personalAccounts}
                groupName={group?.name || 'CleverSplit'}
                defaultAccountId={closeAccountId || personalAccounts[0]?.id || null}
                unimportedShareHint={unimportedShareAmount}
                onOpenExportShare={handleOpenCloseGroupModal}
                onClose={() => setImportIouModalState({ visible: false, debts: [] })}
                onConfirm={handleConfirmImportIouModal}
            />
        </View>
    );
};

// ─── SUB-COMPONENT: ADD EXPENSE MODAL ──────────────────────────────
interface AddExpenseModalProps {
    visible: boolean;
    onClose: () => void;
    groupId: number;
    members: LocalSplitMember[];
    personalAccounts: Account[];
    personalCategories: Category[];
    onExpenseAdded: () => void;
    reloadMembers?: () => Promise<void>;
}

const EXPENSE_CATEGORIES = [
    'Food & Dining', 'Transport', 'Entertainment', 'Shopping',
    'Groceries', 'Utilities', 'Home & Rent', 'Health & Medical',
    'Gifts & Donations', 'Miscellaneous',
];

const AddExpenseModal: React.FC<AddExpenseModalProps> = ({
    visible,
    onClose,
    groupId,
    members,
    personalAccounts,
    personalCategories,
    onExpenseAdded,
    reloadMembers,
}) => {
    const { colors, isDark } = useAppTheme();
    const { currencySymbol } = useCurrency();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const defaultCatMeta = getCategoryMeta('Food & Dining');
    const [title, setTitle] = useState('');
    const [amountStr, setAmountStr] = useState('');
    const [category, setCategory] = useState('Food & Dining');
    const [categoryIcon, setCategoryIcon] = useState<string | null>(defaultCatMeta.icon);
    const [categoryColor, setCategoryColor] = useState<string | null>(defaultCatMeta.color);
    const [paidByMemberId, setPaidByMemberId] = useState<number>(() => {
        const you = members.find(m => m.is_you === 1);
        return you ? you.id : (members[0]?.id || 0);
    });
    const [splitType, setSplitType] = useState<'EQUAL' | 'EXACT'>('EQUAL');
    const [includedMemberIds, setIncludedMemberIds] = useState<number[]>(() => members.map(m => m.id));
    const [exactAmounts, setExactAmounts] = useState<Record<number, string>>({});
    // Inline Add Friend states
    const [showInlineAddMember, setShowInlineAddMember] = useState<'payer' | 'split' | null>(null);
    const [inlineFriendName, setInlineFriendName] = useState('');
    const [inlineFriendUpi, setInlineFriendUpi] = useState('');
    const [isAddingInlineFriend, setIsAddingInlineFriend] = useState(false);

    // Optional personal account deduction when You paid
    const [deductPersonalAccount, setDeductPersonalAccount] = useState(false);
    const [selectedPersonalAccId, setSelectedPersonalAccId] = useState<number | null>(
        personalAccounts[0]?.id || null
    );
    const [personalDeductMode, setPersonalDeductMode] = useState<'FULL_AMOUNT' | 'SHARE_ONLY'>('FULL_AMOUNT');

    const youMemberInModal = useMemo(() => members.find(m => m.is_you === 1), [members]);
    const isPayerYou = Boolean(youMemberInModal && paidByMemberId === youMemberInModal.id);
    const activePersonalAccountId = selectedPersonalAccId || personalAccounts[0]?.id || null;

    const handleSaveInlineFriend = async () => {
        const cleanName = inlineFriendName.trim();
        if (!cleanName) {
            Alert.alert('Required', 'Please enter friend\'s name.');
            return;
        }
        setIsAddingInlineFriend(true);
        try {
            const newMemberId = await addLocalMember(groupId, cleanName, undefined, inlineFriendUpi.trim() || undefined);
            if (reloadMembers) {
                await reloadMembers();
            }
            setIncludedMemberIds(prev => [...prev, newMemberId]);
            if (showInlineAddMember === 'payer') {
                setPaidByMemberId(newMemberId);
            }
            setInlineFriendName('');
            setInlineFriendUpi('');
            setShowInlineAddMember(null);
            if (Platform.OS === 'android') ToastAndroid.show(`Added ${cleanName}! 🎉`, ToastAndroid.SHORT);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to add friend.');
        } finally {
            setIsAddingInlineFriend(false);
        }
    };


    const handleToggleMember = (id: number) => {
        if (includedMemberIds.includes(id)) {
            if (includedMemberIds.length > 1) {
                setIncludedMemberIds(includedMemberIds.filter(x => x !== id));
            }
        } else {
            setIncludedMemberIds([...includedMemberIds, id]);
        }
    };

    const handlePickCustomExpenseIcon = async () => {
        try {
            const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (status !== 'granted') {
                Alert.alert('Permission Required', 'Camera roll permission is required to choose a custom icon.');
                return;
            }
            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ImagePicker.MediaTypeOptions.Images,
                allowsEditing: true,
                aspect: [1, 1],
                quality: 0.7,
            });
            if (!result.canceled && result.assets && result.assets.length > 0) {
                const rawUri = result.assets[0].uri;
                const compressed = await compressCategoryIconForFirestore(rawUri);
                setCategoryIcon(compressed);
                setCategoryColor(colors.primary);
                if (!category || category === 'Miscellaneous') {
                    setCategory('Custom');
                }
            }
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to select custom icon.');
        }
    };

    const handleSave = async () => {
        const total = parseFloat(amountStr);
        if (!title.trim()) {
            Alert.alert('Required', 'Please enter a description for the expense.');
            return;
        }
        if (isNaN(total) || total <= 0) {
            Alert.alert('Invalid Amount', 'Please enter a valid amount.');
            return;
        }
        if (!paidByMemberId) {
            Alert.alert('Missing Payer', 'Please select who paid for this bill.');
            return;
        }

        let computedSplits: { memberId: number; amount: number }[] = [];

        if (splitType === 'EQUAL') {
            const count = Math.max(includedMemberIds.length, 1);
            const share = Math.round((total / count) * 100) / 100;
            let sumSoFar = 0;

            computedSplits = includedMemberIds.map((mid, idx) => {
                if (idx === count - 1) {
                    return { memberId: mid, amount: Math.round((total - sumSoFar) * 100) / 100 };
                }
                sumSoFar += share;
                return { memberId: mid, amount: share };
            });
        } else {
            // EXACT split
            computedSplits = includedMemberIds.map(mid => ({
                memberId: mid,
                amount: parseFloat(exactAmounts[mid] || '0') || 0,
            }));
            const splitSum = computedSplits.reduce((acc, curr) => acc + curr.amount, 0);
            if (Math.abs(splitSum - total) > 0.1) {
                Alert.alert(
                    'Split Mismatch',
                    `Exact split amounts sum to ${currencySymbol}${splitSum.toFixed(2)}, which does not match total ${currencySymbol}${total.toFixed(2)}.`
                );
                return;
            }
        }

        try {
            const resolvedMeta = getCategoryMeta(category, categoryIcon, categoryColor);
            const matchedPersonalCat = personalCategories.find(
                c => c.name.toLowerCase() === (category || '').toLowerCase()
            );
            const shouldLinkPersonal = Boolean(deductPersonalAccount && isPayerYou && activePersonalAccountId);
            await addLocalExpense({
                groupId,
                title: title.trim(),
                amount: total,
                category,
                categoryIcon: categoryIcon || resolvedMeta.icon,
                categoryColor: categoryColor || resolvedMeta.color,
                paidByMemberId,
                splitType,
                splits: computedSplits,
                linkPersonalTransaction: shouldLinkPersonal,
                personalAccountId: shouldLinkPersonal ? activePersonalAccountId || undefined : undefined,
                personalLinkMode: shouldLinkPersonal ? personalDeductMode : undefined,
                personalCategoryId: matchedPersonalCat?.id || personalCategories[0]?.id,
            });

            setTitle('');
            setAmountStr('');
            setCategory('Food & Dining');
            setCategoryIcon(defaultCatMeta.icon);
            setCategoryColor(defaultCatMeta.color);
            setDeductPersonalAccount(false);
            setPersonalDeductMode('FULL_AMOUNT');
            onClose();
            onExpenseAdded();
            if (Platform.OS === 'android') ToastAndroid.show('Expense logged! 💸', ToastAndroid.SHORT);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to save expense.');
        }
    };

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <KeyboardModalContainer
                active={visible}
                style={styles.modalOverlay}
            >
                <View style={[styles.modalCardLarge, { backgroundColor: colors.card }]}>
                    <View style={styles.modalHeader}>
                        <Text style={styles.modalTitle}>Add Group Expense</Text>
                        <IconButton icon="close" size={20} onPress={onClose} />
                    </View>

                    <ScrollView
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={{ paddingBottom: 24 }}
                    >
                        {/* Title & Amount */}
                        <Text style={styles.inputLabel}>EXPENSE NAME</Text>
                        <TextInput
                            style={[styles.textInput, { color: colors.text, borderColor: colors.border }]}
                            placeholder="e.g. Dinner, Fuel"
                            placeholderTextColor={colors.textSecondary}
                            defaultValue={title}
                            onChangeText={setTitle}
                            autoCorrect={false}
                            spellCheck={false}
                        />

                        <Text style={styles.inputLabel}>AMOUNT ({currencySymbol})</Text>
                        <TextInput
                            style={[styles.textInput, { color: colors.text, borderColor: colors.border, fontSize: 20, fontWeight: '800' }]}
                            placeholder="0.00"
                            placeholderTextColor={colors.textSecondary}
                            keyboardType="numeric"
                            defaultValue={amountStr}
                            onChangeText={setAmountStr}
                            autoCorrect={false}
                            spellCheck={false}
                        />

                        {/* Category Selector */}
                        <Text style={styles.inputLabel}>CATEGORY</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }}>
                            <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 2, alignItems: 'center' }}>
                                {/* + Custom Icon Chip */}
                                <TouchableOpacity
                                    onPress={handlePickCustomExpenseIcon}
                                    style={[
                                        styles.catPill,
                                        categoryIcon && isCustomIcon(categoryIcon) && {
                                            backgroundColor: colors.primary + (isDark ? '35' : '18'),
                                            borderColor: colors.primary,
                                        },
                                        { flexDirection: 'row', alignItems: 'center', gap: 6 },
                                    ]}
                                >
                                    <View style={{
                                        width: 20,
                                        height: 20,
                                        borderRadius: 10,
                                        backgroundColor: colors.primary + (isDark ? '40' : '20'),
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                    }}>
                                        {categoryIcon && isCustomIcon(categoryIcon) ? (
                                            <CategoryIcon icon={categoryIcon} size={14} color={colors.primary} />
                                        ) : (
                                            <MaterialCommunityIcons name="image-plus" size={13} color={colors.primary} />
                                        )}
                                    </View>
                                    <Text style={[
                                        styles.catPillText,
                                        categoryIcon && isCustomIcon(categoryIcon) ? { color: colors.primary, fontWeight: '800' } : { color: colors.text },
                                    ]}>
                                        {categoryIcon && isCustomIcon(categoryIcon) ? (category || 'Custom') : '+ Custom Icon'}
                                    </Text>
                                </TouchableOpacity>

                                {/* Built-in Categories */}
                                {EXPENSE_CATEGORIES.map(cat => {
                                    const catMeta = getCategoryMeta(cat);
                                    const isSelected = category === cat && (!categoryIcon || !isCustomIcon(categoryIcon));
                                    return (
                                        <TouchableOpacity
                                            key={cat}
                                            onPress={() => {
                                                setCategory(cat);
                                                setCategoryIcon(catMeta.icon);
                                                setCategoryColor(catMeta.color);
                                            }}
                                            style={[
                                                styles.catPill,
                                                { flexDirection: 'row', alignItems: 'center', gap: 6 },
                                                isSelected && { backgroundColor: colors.primary, borderColor: colors.primary },
                                            ]}
                                        >
                                            <CategoryIcon
                                                icon={catMeta.icon}
                                                size={14}
                                                color={isSelected ? '#ffffff' : catMeta.color}
                                            />
                                            <Text style={[
                                                styles.catPillText,
                                                isSelected ? { color: '#ffffff', fontWeight: '800' } : { color: colors.text },
                                            ]}>
                                                {cat}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}

                                {/* User's Personal Categories with custom icons */}
                                {personalCategories
                                    .filter(pc => isCustomIcon(pc.icon) || !EXPENSE_CATEGORIES.some(ec => ec.toLowerCase() === pc.name.toLowerCase()))
                                    .map(cat => {
                                        const isSelected = category === cat.name && categoryIcon === cat.icon;
                                        return (
                                            <TouchableOpacity
                                                key={`personal_${cat.id}_${cat.name}`}
                                                onPress={() => {
                                                    setCategory(cat.name);
                                                    setCategoryIcon(cat.icon || null);
                                                    setCategoryColor(cat.color || null);
                                                }}
                                                style={[
                                                    styles.catPill,
                                                    isSelected && {
                                                        backgroundColor: (cat.color || colors.primary) + (isDark ? '35' : '18'),
                                                        borderColor: cat.color || colors.primary,
                                                    },
                                                    { flexDirection: 'row', alignItems: 'center', gap: 6 },
                                                ]}
                                            >
                                                <CategoryIcon icon={cat.icon} size={14} color={cat.color || colors.primary} />
                                                <Text style={[
                                                    styles.catPillText,
                                                    isSelected ? { color: cat.color || colors.primary, fontWeight: '800' } : { color: colors.text },
                                                ]}>
                                                    {cat.name}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                            </View>
                        </ScrollView>

                        {/* Paid By Selector */}
                        <Text style={styles.inputLabel}>PAID BY</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }}>
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                {members.map(m => (
                                    <TouchableOpacity
                                        key={m.id}
                                        onPress={() => setPaidByMemberId(m.id)}
                                        style={[
                                            styles.memberPill,
                                            paidByMemberId === m.id && { backgroundColor: colors.primary, borderColor: colors.primary },
                                        ]}
                                    >
                                        <Text style={[
                                            styles.memberPillText,
                                            paidByMemberId === m.id ? { color: '#ffffff', fontWeight: '800' } : { color: colors.text },
                                        ]}>
                                            {formatMemberLabel(m.name, m.is_you)}
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                                <TouchableOpacity
                                    onPress={() => setShowInlineAddMember('payer')}
                                    style={[styles.catPill, { borderStyle: 'dashed', borderColor: colors.primary, flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                                >
                                    <MaterialCommunityIcons name="account-plus-outline" size={14} color={colors.primary} />
                                    <Text style={[styles.catPillText, { color: colors.primary, fontWeight: '700' }]}>+ Add Friend</Text>
                                </TouchableOpacity>
                            </View>
                        </ScrollView>

                        {/* Split Type Selector */}
                        <Text style={styles.inputLabel}>SPLIT METHOD</Text>
                        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                            <TouchableOpacity
                                onPress={() => setSplitType('EQUAL')}
                                style={[styles.splitTypeBtn, splitType === 'EQUAL' && { backgroundColor: colors.primary }]}
                            >
                                <Text style={[styles.splitTypeBtnText, splitType === 'EQUAL' ? { color: '#ffffff' } : { color: colors.text }]}>
                                    Split Equally
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={() => setSplitType('EXACT')}
                                style={[styles.splitTypeBtn, splitType === 'EXACT' && { backgroundColor: colors.primary }]}
                            >
                                <Text style={[styles.splitTypeBtnText, splitType === 'EXACT' ? { color: '#ffffff' } : { color: colors.text }]}>
                                    Exact Amounts
                                </Text>
                            </TouchableOpacity>
                        </View>

                        {/* Split with Member Checkboxes */}
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                            <Text style={styles.inputLabel}>INCLUDED IN BILL</Text>
                            <TouchableOpacity
                                onPress={() => setShowInlineAddMember('split')}
                                style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                            >
                                <MaterialCommunityIcons name="account-plus-outline" size={14} color={colors.primary} />
                                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>+ Add Friend</Text>
                            </TouchableOpacity>
                        </View>
                        <View style={{ gap: 8, marginBottom: 16 }}>
                            {members.map(m => {
                                const isIncluded = includedMemberIds.includes(m.id);
                                return (
                                    <TouchableOpacity
                                        key={m.id}
                                        onPress={() => handleToggleMember(m.id)}
                                        style={[
                                            styles.includedMemberRow,
                                            isIncluded && { borderColor: colors.primary, backgroundColor: isDark ? '#1a1a2e' : '#f5f3ff' },
                                        ]}
                                    >
                                        <MaterialCommunityIcons
                                            name={isIncluded ? 'checkbox-marked-circle' : 'checkbox-blank-circle-outline'}
                                            size={20}
                                            color={isIncluded ? colors.primary : colors.textSecondary}
                                        />
                                        <Text style={{ flex: 1, fontWeight: '700', color: colors.text }}>
                                            {formatMemberLabel(m.name, m.is_you)}
                                        </Text>
                                        {splitType === 'EXACT' && isIncluded ? (
                                            <TextInput
                                                key={`exact-${m.id}`}
                                                style={[styles.exactInput, { color: colors.text, borderColor: colors.border }]}
                                                keyboardType="numeric"
                                                placeholder="0.00"
                                                placeholderTextColor={colors.textSecondary}
                                                defaultValue={exactAmounts[m.id] || ''}
                                                onChangeText={(val) => setExactAmounts(prev => ({ ...prev, [m.id]: val }))}
                                                autoCorrect={false}
                                                spellCheck={false}
                                            />
                                        ) : null}
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        {isPayerYou && personalAccounts.length > 0 && (
                            <View style={styles.personalIntegrationCard}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                    <View style={{ flex: 1, paddingRight: 10 }}>
                                        <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>
                                            Deduct from Personal Account
                                        </Text>
                                        <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                                            {deductPersonalAccount
                                                ? personalDeductMode === 'FULL_AMOUNT'
                                                    ? 'Deducts full bill you paid from your account'
                                                    : 'Deducts only your personal share from your account'
                                                : 'Personal bank & cash accounts will NOT be affected'}
                                        </Text>
                                    </View>
                                    <NativeSwitch
                                        testID="add-expense-affect-account-switch"
                                        value={deductPersonalAccount}
                                        onValueChange={setDeductPersonalAccount}
                                        color={colors.primary}
                                    />
                                </View>

                                {deductPersonalAccount && (
                                    <View style={{ marginTop: 12 }}>
                                        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                                            <TouchableOpacity
                                                onPress={() => setPersonalDeductMode('FULL_AMOUNT')}
                                                style={[
                                                    styles.splitTypeBtn,
                                                    personalDeductMode === 'FULL_AMOUNT' && { backgroundColor: colors.primary },
                                                ]}
                                            >
                                                <Text style={[styles.splitTypeBtnText, personalDeductMode === 'FULL_AMOUNT' ? { color: '#ffffff' } : { color: colors.text }]}>
                                                    Full Bill Paid
                                                </Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity
                                                onPress={() => setPersonalDeductMode('SHARE_ONLY')}
                                                style={[
                                                    styles.splitTypeBtn,
                                                    personalDeductMode === 'SHARE_ONLY' && { backgroundColor: colors.primary },
                                                ]}
                                            >
                                                <Text style={[styles.splitTypeBtnText, personalDeductMode === 'SHARE_ONLY' ? { color: '#ffffff' } : { color: colors.text }]}>
                                                    My Share Only
                                                </Text>
                                            </TouchableOpacity>
                                        </View>

                                        <Text style={styles.inputLabel}>PAY FROM ACCOUNT</Text>
                                        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                                {personalAccounts.map(acc => (
                                                    <TouchableOpacity
                                                        key={acc.id}
                                                        onPress={() => setSelectedPersonalAccId(acc.id)}
                                                        style={[
                                                            styles.accPill,
                                                            activePersonalAccountId === acc.id && { backgroundColor: '#6366f1', borderColor: '#6366f1' },
                                                        ]}
                                                    >
                                                        <Text style={[
                                                            styles.accPillText,
                                                            activePersonalAccountId === acc.id ? { color: '#ffffff', fontWeight: '800' } : { color: colors.text },
                                                        ]}>
                                                            {acc.name}
                                                        </Text>
                                                    </TouchableOpacity>
                                                ))}
                                            </View>
                                        </ScrollView>
                                    </View>
                                )}
                            </View>
                        )}

                        <Button
                            mode="contained"
                            onPress={handleSave}
                            style={{ backgroundColor: colors.primary, borderRadius: 14, marginTop: 16 }}
                        >
                            Save Expense
                        </Button>
                    {/* Inline Add Friend Modal */}
                    <Modal
                        visible={!!showInlineAddMember}
                        transparent
                        animationType="fade"
                        onRequestClose={() => setShowInlineAddMember(null)}
                    >
                        <View style={styles.modalOverlay}>
                            <View style={[styles.modalCard, { backgroundColor: colors.card, maxWidth: 360 }]}>
                                <View style={styles.modalHeader}>
                                    <Text style={styles.modalTitle}>Add Friend to Group</Text>
                                    <IconButton icon="close" size={20} onPress={() => setShowInlineAddMember(null)} />
                                </View>

                                <Text style={styles.inputLabel}>FRIEND NAME</Text>
                                <TextInput
                                    key={showInlineAddMember ? 'friend-name-open' : 'friend-name-closed'}
                                    style={[styles.textInput, { color: colors.text, borderColor: colors.border }]}
                                    placeholder="e.g. Rahul, Priya"
                                    placeholderTextColor={colors.textSecondary}
                                    defaultValue={inlineFriendName}
                                    onChangeText={setInlineFriendName}
                                    autoCorrect={false}
                                    spellCheck={false}
                                    autoFocus
                                />

                                <Text style={styles.inputLabel}>UPI ID (OPTIONAL)</Text>
                                <TextInput
                                    key={showInlineAddMember ? 'friend-upi-open' : 'friend-upi-closed'}
                                    style={[styles.textInput, { color: colors.text, borderColor: colors.border }]}
                                    placeholder="e.g. friend@okhdfcbank"
                                    placeholderTextColor={colors.textSecondary}
                                    defaultValue={inlineFriendUpi}
                                    onChangeText={setInlineFriendUpi}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    spellCheck={false}
                                />

                                <Button
                                    mode="contained"
                                    loading={isAddingInlineFriend}
                                    disabled={isAddingInlineFriend || !inlineFriendName.trim()}
                                    onPress={handleSaveInlineFriend}
                                    style={{ backgroundColor: colors.primary, borderRadius: 14, marginTop: 12 }}
                                >
                                    Add & Select
                                </Button>
                            </View>
                        </View>
                    </Modal>
                    </ScrollView>
                </View>
            </KeyboardModalContainer>
        </Modal>
    );
};

// ─── SUB-COMPONENT: ADD MEMBER MODAL ──────────────────────────────
interface AddMemberModalProps {
    visible: boolean;
    onClose: () => void;
    groupId: number;
    onMemberAdded: () => void;
}

const AddMemberModal: React.FC<AddMemberModalProps> = ({ visible, onClose, groupId, onMemberAdded }) => {
    const { colors, isDark } = useAppTheme();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
    const [name, setName] = useState('');
    const [upiId, setUpiId] = useState('');
    const [phone, setPhone] = useState('');

    const handleAdd = async () => {
        if (!name.trim()) {
            Alert.alert('Required', 'Please enter a name for your friend.');
            return;
        }
        try {
            await addLocalMember(groupId, name.trim(), phone.trim() || undefined, upiId.trim() || undefined);
            setName('');
            setUpiId('');
            setPhone('');
            onClose();
            onMemberAdded();
            if (Platform.OS === 'android') ToastAndroid.show('Friend added! 👤', ToastAndroid.SHORT);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to add friend.');
        }
    };

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <KeyboardModalContainer
                active={visible}
                style={styles.modalOverlay}
            >
                <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
                    <View style={styles.modalHeader}>
                        <Text style={styles.modalTitle}>Add Friend</Text>
                        <IconButton icon="close" size={20} onPress={onClose} />
                    </View>

                    <ScrollView
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={{ paddingBottom: 20 }}
                    >
                        <Text style={styles.inputLabel}>MEMBER NAME</Text>
                        <TextInput
                            style={[styles.textInput, { color: colors.text, borderColor: colors.border }]}
                            placeholder="e.g. Rahul"
                            placeholderTextColor={colors.textSecondary}
                            defaultValue={name}
                            onChangeText={setName}
                            autoCorrect={false}
                            spellCheck={false}
                        />

                        <Text style={styles.inputLabel}>UPI ID (OPTIONAL)</Text>
                        <TextInput
                            style={[styles.textInput, { color: colors.text, borderColor: colors.border }]}
                            placeholder="e.g. friend@okhdfcbank"
                            placeholderTextColor={colors.textSecondary}
                            defaultValue={upiId}
                            onChangeText={setUpiId}
                            autoCapitalize="none"
                            autoCorrect={false}
                            spellCheck={false}
                        />

                        <Button
                            mode="contained"
                            onPress={handleAdd}
                            style={{ backgroundColor: colors.primary, borderRadius: 14, marginTop: 12 }}
                        >
                            Add to Group
                        </Button>
                    </ScrollView>
                </View>
            </KeyboardModalContainer>
        </Modal>
    );
};

// ─── STYLES ────────────────────────────────────────────────────────
const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    topBar: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingTop: 8,
        paddingBottom: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.border,
    },
    topBarTitle: {
        fontSize: 16,
        fontWeight: '900',
        color: colors.text,
    },
    topBarSubtitle: {
        fontSize: 11,
        color: colors.textSecondary,
    },
    heroCard: {
        marginHorizontal: 16,
        marginTop: 12,
        backgroundColor: colors.card,
        borderRadius: 20,
        padding: 16,
        borderWidth: isDark ? 1 : 0,
        borderColor: colors.border,
        elevation: 2,
    },
    heroRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    heroLabel: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.8,
        color: colors.textSecondary,
        marginBottom: 2,
    },
    heroSpentValue: {
        fontSize: 24,
        fontWeight: '900',
        color: colors.text,
    },
    balancePill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 12,
    },
    balancePillText: {
        fontSize: 12,
        fontWeight: '800',
    },
    tabSwitcher: {
        flexDirection: 'row',
        marginHorizontal: 16,
        marginTop: 12,
        marginBottom: 8,
        backgroundColor: isDark ? '#1a1a24' : '#f1f5f9',
        borderRadius: 14,
        padding: 4,
        gap: 4,
    },
    tabButton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 8,
        borderRadius: 10,
        gap: 5,
    },
    tabButtonActive: {
        backgroundColor: colors.card,
        elevation: 1,
    },
    settleTabHighlight: {
        backgroundColor: isDark ? '#064e3b' : '#ecfdf5',
    },
    tabButtonText: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.textSecondary,
    },
    tabButtonTextActive: {
        color: colors.primary,
        fontWeight: '900',
    },
    scrollContent: {
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 90,
    },
    emptyState: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 40,
        paddingHorizontal: 24,
    },
    emptyTitle: {
        fontSize: 17,
        fontWeight: '800',
        color: colors.text,
        marginTop: 12,
    },
    emptySubtitle: {
        fontSize: 13,
        color: colors.textSecondary,
        textAlign: 'center',
        marginTop: 6,
        lineHeight: 18,
    },
    expenseCard: {
        backgroundColor: colors.card,
        borderRadius: 16,
        padding: 14,
        marginBottom: 10,
        borderWidth: isDark ? 1 : 0,
        borderColor: colors.border,
        elevation: 1,
    },
    expenseHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    expenseLeft: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
    },
    expenseTitle: {
        fontSize: 14,
        fontWeight: '800',
        color: colors.text,
    },
    expenseMeta: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 2,
    },
    expenseAmount: {
        fontSize: 16,
        fontWeight: '900',
        color: colors.text,
    },
    linkedBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        backgroundColor: '#e0e7ff',
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 8,
        marginTop: 4,
    },
    linkedBadgeText: {
        fontSize: 9,
        fontWeight: '700',
        color: '#4338ca',
    },
    splitChipsContainer: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        marginTop: 10,
        paddingTop: 8,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.border,
    },
    splitChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: isDark ? '#272732' : '#f8fafc',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    splitChipName: {
        fontSize: 11,
        color: colors.textSecondary,
    },
    splitChipAmount: {
        fontSize: 11,
        fontWeight: '700',
        color: colors.text,
    },
    sectionHeaderTitle: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.8,
        color: colors.textSecondary,
        marginBottom: 8,
        marginTop: 4,
    },
    balanceCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.card,
        borderRadius: 16,
        padding: 14,
        marginBottom: 8,
        borderWidth: isDark ? 1 : 0,
        borderColor: colors.border,
    },
    avatarCircle: {
        width: 38,
        height: 38,
        borderRadius: 19,
        alignItems: 'center',
        justifyContent: 'center',
    },
    avatarInitial: {
        fontSize: 16,
        fontWeight: '900',
        color: '#ffffff',
    },
    memberName: {
        fontSize: 14,
        fontWeight: '800',
        color: colors.text,
    },
    youBadge: {
        backgroundColor: colors.primary,
        paddingHorizontal: 6,
        paddingVertical: 1,
        borderRadius: 6,
    },
    youBadgeText: {
        fontSize: 9,
        fontWeight: '800',
        color: '#ffffff',
    },
    memberSubText: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 2,
    },
    netBalanceText: {
        fontSize: 16,
        fontWeight: '900',
    },
    presentationHero: {
        backgroundColor: isDark ? '#064e3b' : '#ecfdf5',
        borderRadius: 18,
        padding: 16,
        marginBottom: 14,
        borderWidth: 1,
        borderColor: isDark ? '#059669' : '#a7f3d0',
    },
    presentationHeroTitle: {
        fontSize: 15,
        fontWeight: '900',
        color: isDark ? '#34d399' : '#065f46',
    },
    presentationHeroDesc: {
        fontSize: 12,
        color: isDark ? '#a7f3d0' : '#047857',
        lineHeight: 17,
    },
    debtCard: {
        backgroundColor: colors.card,
        borderRadius: 20,
        padding: 16,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: colors.border,
        elevation: 2,
    },
    debtCardReceiving: {
        borderColor: '#10b981',
        backgroundColor: isDark ? '#14271f' : '#f0fdf4',
    },
    debtCardPaying: {
        borderColor: '#f59e0b',
        backgroundColor: isDark ? '#291d12' : '#fffbeb',
    },
    debtHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 12,
    },
    debtWhoText: {
        fontSize: 16,
        color: colors.text,
    },
    debtAmount: {
        fontSize: 22,
        fontWeight: '900',
        color: colors.text,
    },
    debtActionsRow: {
        flexDirection: 'row',
        gap: 8,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.border,
        paddingTop: 10,
    },
    debtActionButton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 12,
        gap: 6,
    },
    debtActionTextLight: {
        fontSize: 13,
        fontWeight: '800',
        color: '#ffffff',
    },
    debtActionTextDark: {
        fontSize: 13,
        fontWeight: '700',
    },
    whatsAppShareBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#25D366',
        borderRadius: 16,
        paddingVertical: 14,
        marginTop: 12,
        gap: 8,
        elevation: 2,
    },
    whatsAppShareBtnText: {
        fontSize: 14,
        fontWeight: '800',
        color: '#ffffff',
    },
    fab: {
        position: 'absolute',
        bottom: 24,
        right: 24,
        borderRadius: 28,
        elevation: 6,
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.6)',
        justifyContent: 'flex-end',
    },
    modalCard: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        padding: 20,
    },
    modalCardLarge: {
        maxHeight: '90%',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        padding: 20,
    },
    modalHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 12,
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: '900',
    },
    inputLabel: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.8,
        color: colors.textSecondary,
        marginBottom: 6,
        marginTop: 8,
    },
    textInput: {
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 10,
        fontSize: 14,
        marginBottom: 6,
    },
    catPill: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceVariant,
    },
    catPillText: {
        fontSize: 12,
    },
    memberPill: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceVariant,
    },
    memberPillText: {
        fontSize: 12,
    },
    splitTypeBtn: {
        flex: 1,
        paddingVertical: 8,
        borderRadius: 10,
        alignItems: 'center',
        backgroundColor: colors.surfaceVariant,
    },
    splitTypeBtnText: {
        fontSize: 12,
        fontWeight: '700',
    },
    includedMemberRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        gap: 10,
    },
    exactInput: {
        borderWidth: 1,
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 4,
        width: 80,
        textAlign: 'right',
        fontSize: 13,
        fontWeight: '700',
    },
    personalIntegrationCard: {
        backgroundColor: colors.surfaceVariant,
        borderRadius: 16,
        padding: 14,
        marginTop: 10,
        borderWidth: 1,
        borderColor: colors.border,
    },
    accPill: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
    },
    accPillText: {
        fontSize: 11,
    },
    modePill: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: 6,
        borderRadius: 8,
        backgroundColor: colors.card,
    },
    methodPill: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: 8,
        borderRadius: 10,
        backgroundColor: colors.surfaceVariant,
    },
    methodPillText: {
        fontSize: 12,
    },
    qrHeaderBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 12,
        borderWidth: 1,
    },
    qrHeaderBtnText: {
        fontSize: 12,
        fontWeight: '800',
    },
    showMyQrPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
        borderWidth: 1,
        marginTop: 4,
    },
    showMyQrPillText: {
        fontSize: 11,
        fontWeight: '800',
    },
    showQrInSettleBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1.5,
        marginTop: 10,
    },
    showQrInSettleBtnText: {
        fontSize: 13,
        fontWeight: '800',
    },
    closedBanner: {
        backgroundColor: '#4338ca',
        borderRadius: 14,
        paddingHorizontal: 16,
        paddingVertical: 12,
        marginHorizontal: 16,
        marginBottom: 12,
    },
    closedBannerTitle: {
        fontSize: 12,
        fontWeight: '900',
        color: '#ffffff',
        letterSpacing: 0.5,
    },
    closedBannerSubtitle: {
        fontSize: 12,
        color: '#e0e7ff',
        marginTop: 4,
        lineHeight: 16,
    },
    closeGroupBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        backgroundColor: '#4338ca',
        borderRadius: 14,
        paddingVertical: 14,
        marginTop: 14,
        marginBottom: 4,
    },
    closeGroupBtnText: {
        color: '#ffffff',
        fontWeight: '800',
        fontSize: 14,
    },
    closedInfoCard: {
        alignItems: 'center',
        padding: 24,
        backgroundColor: colors.surfaceVariant,
        borderRadius: 16,
        marginTop: 16,
        marginBottom: 12,
        gap: 8,
    },
    closedInfoCardTitle: {
        fontSize: 15,
        fontWeight: '800',
        color: colors.text,
        textAlign: 'center',
    },
    closedInfoCardSubtitle: {
        fontSize: 12,
        color: colors.textSecondary,
        textAlign: 'center',
        lineHeight: 18,
    },
    closeSummaryBox: {
        borderRadius: 16,
        padding: 18,
        alignItems: 'center',
        marginTop: 8,
    },
    importExpensePill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
        marginTop: 4,
    },
    importExpensePillText: {
        fontSize: 10,
        fontWeight: '800',
    },
    iouQuickSyncBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 14,
        paddingVertical: 10,
        backgroundColor: colors.surfaceVariant,
        borderRadius: 14,
        marginBottom: 14,
        borderWidth: 1,
        borderColor: colors.border,
    },
    quickImportPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 7,
        borderRadius: 10,
    },
});
