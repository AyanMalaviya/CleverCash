// src/screens/AddTransactionScreen.tsx
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { View, StyleSheet, Alert, Keyboard, Image, TouchableOpacity, Modal, Platform, TextInput as RNTextInput } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { TextInput, Button, Text, Chip, HelperText, IconButton, Card, Divider, ActivityIndicator } from 'react-native-paper';
import { GlassSheenOverlay, NativeDateTimePicker, NativeSegmentedControl, NativeSwitch, RelatedScreenLink, getGlassCardStyle } from '../components/ui';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { addTransaction, updateTransaction, getAccounts, getCategoriesOrdered, getCategorySortMode, addIouTransaction, updateIouTransaction, parseTxDate, getTransactionById, recordOneTimeSplitBill } from '../database/services';
import { Account, TransactionType, Category, CategorySortMode, Transaction } from '../types/database';
import { APP_ROUTES, navigateToScreen, toRouteParams } from '../navigation/routes';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { KeyboardAwareScrollView, KeyboardToolbar } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { CategoryIcon } from '../components/CategoryIcon';
import { AppIcon3D } from '../components/AppIcon3D';
import { PayViaUpiModal, QrUpiBadgeButton } from '../components/PayViaUpiModal';
import { AffectBalanceToggleRow } from '../components/AffectBalanceToggleRow';
import { OneTimeSplitModal, OneTimeSplitFriendDraft, OneTimeSplitResolution } from '../components/OneTimeSplitModal';
import { getUserUpiId, saveUserUpiId } from '../services/AuthService';
import { fromMinorUnits, splitEqually, toMinorUnits } from '../utils/moneyMath';
import { predictCategoryForTitle } from '../utils/categoryPredictor';
import { showActionFeedback } from '../services/FeedbackToastService';
import { playMajorFeedback } from '../services/FeedbackEffectsService';

export default function AddTransactionScreen() {
    const router = useRouter();
    const navigation = useNavigation();
    const localParams = useLocalSearchParams<{
        transactionId?: string;
        iouAccountId?: string;
        isIou?: string;
        title?: string;
        prefilledTitle?: string;
        amount?: string;
        type?: string;
        prefilledType?: string;
        categoryId?: string;
    }>();
    const { colors, isDark, themeMode, frostedGlass } = useAppTheme();
    const { formatAmount, currencySymbol } = useCurrency();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);

    const transactionIdParam = localParams.transactionId ? Number(localParams.transactionId) : null;
    const [editingTx, setEditingTx] = useState<Transaction | null>(null);
    const preselectedIouAccountId = localParams.iouAccountId ? Number(localParams.iouAccountId) : undefined;
    const isParamIou = localParams.isIou === '1' || localParams.isIou === 'true';

    const [initialTitle, setInitialTitle] = useState(localParams.title || localParams.prefilledTitle || '');
    const [initialAmount, setInitialAmount] = useState(localParams.amount ? String(localParams.amount) : '');
    const initialType: TransactionType =
        localParams.type?.toUpperCase() === 'INCOME' || localParams.prefilledType?.toUpperCase() === 'INCOME'
            ? 'INCOME'
            : 'EXPENSE';

    const [title, setTitle] = useState(initialTitle);
    const [amount, setAmount] = useState(initialAmount);
    const [type, setType] = useState<TransactionType>(initialType);
    const [date, setDate] = useState(() => new Date());
    const [notes, setNotes] = useState(''); 
    
    const [selectedAccountId, setSelectedAccountId] = useState<number | null>(null);
    const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(localParams.categoryId ? Number(localParams.categoryId) : null);
    
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [categorySortMode, setCategorySortMode] = useState<CategorySortMode>('ALPHABETICAL');
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [isLoadingData, setIsLoadingData] = useState(true);
    const [accountSystemMode, setAccountSystemMode] = useState<'SINGLE' | 'MULTIPLE'>('MULTIPLE');

    const [isIouMode, setIsIouMode] = useState(!!preselectedIouAccountId || isParamIou);
    const [hasManuallySelectedCategory, setHasManuallySelectedCategory] = useState(!!localParams.categoryId);
    const [autoCategorizedName, setAutoCategorizedName] = useState<string | null>(null);
    const [iouSourceAccountId, setIouSourceAccountId] = useState<number | null>(null);
    const [showSingleAccountSelector, setShowSingleAccountSelector] = useState(false);
    const [showIouSourceSelector, setShowIouSourceSelector] = useState(false);
    const [imageUri, setImageUri] = useState<string | null>(null);
    const [affectsBalance, setAffectsBalance] = useState<boolean>(true);
    const hydratedTxIdRef = useRef<number | null>(null);
    const hasLoadedOnceRef = useRef(false);
    const savingRef = useRef(false);
    const editingTxRef = useRef(editingTx);
    const selectedAccountIdRef = useRef(selectedAccountId);
    const selectedCategoryIdRef = useRef(selectedCategoryId);
    const iouSourceAccountIdRef = useRef(iouSourceAccountId);
    const initialTitleRef = useRef(initialTitle);
    useEffect(() => {
        editingTxRef.current = editingTx;
        selectedAccountIdRef.current = selectedAccountId;
        selectedCategoryIdRef.current = selectedCategoryId;
        iouSourceAccountIdRef.current = iouSourceAccountId;
        initialTitleRef.current = initialTitle;
    }, [editingTx, selectedAccountId, selectedCategoryId, iouSourceAccountId, initialTitle]);
    const [isImageModalVisible, setIsImageModalVisible] = useState(false);
    const [isUpiModalVisible, setIsUpiModalVisible] = useState(false);
    const [isQrScannerVisible, setIsQrScannerVisible] = useState(false);
    const [isSplitExpanded, setIsSplitExpanded] = useState(false);
    const [splitIncludeSelf, setSplitIncludeSelf] = useState(true);
    const [splitMode, setSplitMode] = useState<'EQUAL' | 'CUSTOM'>('EQUAL');
    const [splitFriends, setSplitFriends] = useState<{ id: string; name: string; existingIouAccountId?: number | null }[]>([]);
    const [splitCustomMap, setSplitCustomMap] = useState<Record<string, string>>({});
    const [splitCustomResetKey, setSplitCustomResetKey] = useState(0);
    const [newFriendNameInput, setNewFriendNameInput] = useState('');
    const [newFriendInputKey, setNewFriendInputKey] = useState(0);
    const [userUpiId, setUserUpiId] = useState('');
    const [isOneTimeSplitModalVisible, setIsOneTimeSplitModalVisible] = useState(false);

    useEffect(() => {
        if (typeof (navigation as any)?.setOptions !== 'function') return;
        if (!isIouMode && !editingTx) {
            navigation.setOptions({
                headerRight: () => (
                    <View style={{ marginRight: 6 }}>
                        <QrUpiBadgeButton
                            testID="add-tx-qr-upi-btn"
                            compact
                            onPress={() => {
                                Keyboard.dismiss();
                                setIsUpiModalVisible(true);
                            }}
                        />
                    </View>
                ),
            });
        } else {
            navigation.setOptions({ headerRight: undefined });
        }
    }, [navigation, isIouMode, editingTx]);
    
    const isMounted = useRef(true);
    const timeoutRefs = useRef<ReturnType<typeof setTimeout>[]>([]);

    useEffect(() => {
        isMounted.current = true;
        const timeouts = timeoutRefs.current;
        return () => {
            isMounted.current = false;
            timeouts.forEach(clearTimeout);
        };
    }, []);

    const sortAccounts = useCallback(async (rawAccounts: Account[]) => {
        try {
            const savedOrder = await AsyncStorage.getItem('@account_order');
            if (savedOrder) {
                const orderedIds: number[] = JSON.parse(savedOrder);
                return [...rawAccounts].sort((a, b) => {
                    const indexA = orderedIds.indexOf(a.id);
                    const indexB = orderedIds.indexOf(b.id);
                    if (indexA === -1) return 1;
                    if (indexB === -1) return -1;
                    return indexA - indexB;
                });
            }
        } catch (e) {
            console.error("Failed to load account order", e);
        }
        return rawAccounts;
    }, []);

    const pickImageFromGallery = async () => {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!isMounted.current) return;
        
        if (status !== 'granted') {
            Alert.alert('Permission Denied', 'We need access to your photos to attach a receipt.');
            return;
        }

        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'], 
            allowsEditing: false, 
            quality: 0.3,
        });

        if (!isMounted.current) return;
        if (!result.canceled) {
            setImageUri(result.assets[0].uri);
        }
    };

    const takePhotoWithCamera = async () => {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (!isMounted.current) return;

        if (status !== 'granted') {
            Alert.alert('Permission Denied', 'We need camera access to snap a receipt.');
            return;
        }

        const result = await ImagePicker.launchCameraAsync({
            allowsEditing: false, 
            quality: 0.3,
        });

        if (!isMounted.current) return;
        if (!result.canceled) {
            setImageUri(result.assets[0].uri);
        }
    };

    useFocusEffect(
        useCallback(() => {
            let isActive = true;

            const loadDataOnce = async () => {
                if (!hasLoadedOnceRef.current) {
                    setIsLoadingData(true);
                }
                try {
                    const shouldHydrateTx = Boolean(transactionIdParam && hydratedTxIdRef.current !== transactionIdParam);
                    const [fetchedAccounts, fetchedCategories, savedAccMode, savedSortMode, loadedTx, savedUpi] = await Promise.all([
                        getAccounts(),
                        getCategoriesOrdered(),
                        AsyncStorage.getItem('@account_system_mode'),
                        getCategorySortMode(),
                        shouldHydrateTx ? getTransactionById(transactionIdParam!) : Promise.resolve(null),
                        getUserUpiId(),
                    ]);

                    const sortedAccounts = await sortAccounts(fetchedAccounts);
                    if (!isActive || !isMounted.current) return;

                    hasLoadedOnceRef.current = true;
                    if (savedAccMode === 'SINGLE' || savedAccMode === 'MULTIPLE') {
                        setAccountSystemMode(savedAccMode);
                    }
                    if (savedSortMode) {
                        setCategorySortMode(savedSortMode);
                    }

                    setAccounts(sortedAccounts);
                    setCategories(fetchedCategories);
                    setUserUpiId(savedUpi || '');

                    if (loadedTx) {
                        hydratedTxIdRef.current = loadedTx.id;
                        setEditingTx(loadedTx);
                        setInitialTitle(loadedTx.title);
                        setInitialAmount(loadedTx.amount.toString());
                        setTitle(loadedTx.title);
                        setAmount(loadedTx.amount.toString());
                        setDate(parseTxDate(loadedTx.date));
                        setNotes(loadedTx.notes || '');
                        setImageUri(loadedTx.image_uri || null);
                        setAffectsBalance(loadedTx.affects_balance !== 0);
                        setHasManuallySelectedCategory(!!loadedTx.category_id);

                        const toAcc = loadedTx.to_account_id ? sortedAccounts.find(a => a.id === loadedTx.to_account_id) : null;
                        const fromAcc = sortedAccounts.find(a => a.id === loadedTx.account_id);

                        if (loadedTx.type === 'TRANSFER' && (fromAcc?.type === 'IOU' || (!loadedTx.category_id && !loadedTx.image_uri))) {
                            router.replace({
                                pathname: APP_ROUTES.ADD_TRANSFER,
                                params: { transferId: String(loadedTx.id) },
                            });
                            return;
                        }

                        const isIou = isParamIou || toAcc?.type === 'IOU' || fromAcc?.type === 'IOU';

                        if (isIou) {
                            setIsIouMode(true);
                            if (toAcc?.type === 'IOU' && loadedTx.type === 'TRANSFER') {
                                setType('EXPENSE');
                                setSelectedAccountId(toAcc.id);
                                setIouSourceAccountId(loadedTx.account_id);
                            } else if (fromAcc?.type === 'IOU' && (loadedTx.type === 'EXPENSE' || loadedTx.type === 'INCOME')) {
                                setType('INCOME');
                                setSelectedAccountId(fromAcc.id);
                                const realAccounts = sortedAccounts.filter(a => a.type !== 'IOU');
                                if (realAccounts.length > 0) setIouSourceAccountId(realAccounts[0].id);
                            }
                            if (loadedTx.category_id) {
                                setSelectedCategoryId(loadedTx.category_id);
                            }
                        } else {
                            setIsIouMode(false);
                            setSelectedAccountId(loadedTx.account_id);
                            setType(loadedTx.type === 'TRANSFER' ? 'EXPENSE' : loadedTx.type);
                            if (loadedTx.category_id) {
                                setSelectedCategoryId(loadedTx.category_id);
                            }
                        }
                    } else if (!editingTxRef.current) {
                        if (initialTitleRef.current && !selectedCategoryIdRef.current) {
                            const predicted = predictCategoryForTitle(initialTitleRef.current, fetchedCategories);
                            if (predicted) {
                                setSelectedCategoryId(predicted.id);
                                setAutoCategorizedName(predicted.name);
                            }
                        }

                        if (preselectedIouAccountId && !selectedAccountIdRef.current) {
                            setIsIouMode(true);
                            setSelectedAccountId(preselectedIouAccountId);
                            const realAccounts = sortedAccounts.filter(a => a.type !== 'IOU');
                            if (realAccounts.length > 0) setIouSourceAccountId(realAccounts[0].id);
                        } else {
                            const standardAccounts = sortedAccounts.filter(a => a.type !== 'IOU');
                            if (standardAccounts.length > 0 && !selectedAccountIdRef.current) {
                                setSelectedAccountId(standardAccounts[0].id);
                            }
                            if (standardAccounts.length > 0 && !iouSourceAccountIdRef.current) {
                                setIouSourceAccountId(standardAccounts[0].id);
                            }
                        }
                    }
                } catch (error) {
                    if (isMounted.current) console.error("Failed to load screen data:", error);
                } finally {
                    if (isActive && isMounted.current) setIsLoadingData(false);
                }
            };

            loadDataOnce();
            return () => { isActive = false; };
        }, [transactionIdParam, preselectedIouAccountId, isParamIou, sortAccounts, router])
    );

    const { iouAccounts, realAccounts } = useMemo(() => {
        const ious: Account[] = [];
        const reals: Account[] = [];
        accounts.forEach(a => {
            if (a.type === 'IOU') ious.push(a);
            else reals.push(a);
        });
        return { iouAccounts: ious, realAccounts: reals };
    }, [accounts]);

    const defaultAccount = useMemo(() => realAccounts[0] || null, [realAccounts]);

    const activeAccount = useMemo(() => {
        return realAccounts.find(a => a.id === selectedAccountId) || defaultAccount;
    }, [realAccounts, selectedAccountId, defaultAccount]);

    const activeIouSourceAccount = useMemo(() => {
        return realAccounts.find(a => a.id === iouSourceAccountId) || defaultAccount;
    }, [realAccounts, iouSourceAccountId, defaultAccount]);

    const totalPersonalBalance = useMemo(() => {
        return realAccounts.reduce((sum, a) => sum + (Number(a.balance) || 0), 0);
    }, [realAccounts]);

    const visibleAccounts = useMemo(() => isIouMode ? iouAccounts : realAccounts, [isIouMode, iouAccounts, realAccounts]);

    const showSplitDropdown = !isIouMode && !editingTx && type === 'EXPENSE';
    const isSplitActive = showSplitDropdown && isSplitExpanded && splitFriends.length > 0;
    const splitBillMinor = useMemo(() => {
        const parsed = parseFloat(amount);
        return Number.isFinite(parsed) && parsed > 0 ? toMinorUnits(parsed) : 0;
    }, [amount]);

    const splitBreakdown = useMemo(() => {
        const friendsDraft: OneTimeSplitFriendDraft[] = [];
        let yourShareMinor = 0;

        if (splitFriends.length > 0 && splitBillMinor > 0) {
            if (splitMode === 'EQUAL') {
                const slots = [
                    ...(splitIncludeSelf ? ['__self__'] : []),
                    ...splitFriends.map((f) => f.id),
                ];
                const shares = splitEqually(fromMinorUnits(splitBillMinor), slots.length);
                let idx = 0;
                if (splitIncludeSelf) {
                    yourShareMinor = toMinorUnits(shares[idx++] ?? 0);
                }
                for (const f of splitFriends) {
                    friendsDraft.push({
                        id: f.id,
                        name: f.name,
                        amount: shares[idx++] ?? 0,
                        existingIouAccountId: f.existingIouAccountId ?? null,
                    });
                }
            } else {
                if (splitIncludeSelf) {
                    const selfVal = parseFloat(splitCustomMap.__self__ || '');
                    yourShareMinor = Number.isFinite(selfVal) && selfVal > 0 ? toMinorUnits(selfVal) : 0;
                }
                for (const f of splitFriends) {
                    const raw = parseFloat(splitCustomMap[f.id] || '');
                    const minor = Number.isFinite(raw) && raw > 0 ? toMinorUnits(raw) : 0;
                    friendsDraft.push({
                        id: f.id,
                        name: f.name,
                        amount: fromMinorUnits(minor),
                        existingIouAccountId: f.existingIouAccountId ?? null,
                    });
                }
            }
        } else {
            for (const f of splitFriends) {
                friendsDraft.push({
                    id: f.id,
                    name: f.name,
                    amount: 0,
                    existingIouAccountId: f.existingIouAccountId ?? null,
                });
            }
        }

        const friendsTotalMinor = friendsDraft.reduce((sum, f) => sum + toMinorUnits(f.amount), 0);
        const allocatedMinor = yourShareMinor + friendsTotalMinor;
        const remainingMinor = splitBillMinor - allocatedMinor;
        const hasZeroFriend = friendsDraft.some((f) => toMinorUnits(f.amount) <= 0);
        const isExact = splitBillMinor > 0 && friendsDraft.length > 0 && !hasZeroFriend && remainingMinor === 0;

        return {
            yourShare: fromMinorUnits(yourShareMinor),
            yourShareMinor,
            friends: friendsDraft,
            friendsTotal: fromMinorUnits(friendsTotalMinor),
            friendsTotalMinor,
            remainingMinor,
            remainingAmount: fromMinorUnits(Math.abs(remainingMinor)),
            hasZeroFriend,
            isExact,
        };
    }, [splitFriends, splitBillMinor, splitMode, splitIncludeSelf, splitCustomMap]);

    const selectedCategoryName = useMemo(() => {
        if (!selectedCategoryId) return null;
        return categories.find((c) => c.id === selectedCategoryId)?.name || null;
    }, [categories, selectedCategoryId]);

    const seedCustomSharesEqually = (
        targetFriends: { id: string }[],
        includeSelf: boolean
    ) => {
        const nextMap: Record<string, string> = {};
        if (splitBillMinor > 0) {
            const slots = [...(includeSelf ? ['__self__'] : []), ...targetFriends.map((f) => f.id)];
            const shares = splitEqually(fromMinorUnits(splitBillMinor), slots.length);
            slots.forEach((slotId, i) => {
                nextMap[slotId] = (shares[i] ?? 0).toFixed(2);
            });
        }
        setSplitCustomMap(nextMap);
        setSplitCustomResetKey((k) => k + 1);
    };

    const handleToggleIouSplitFriend = (acc: Account) => {
        Keyboard.dismiss();
        const id = `iou-${acc.id}`;
        setSplitFriends((prev) => {
            const exists = prev.some((f) => f.id === id);
            const next = exists
                ? prev.filter((f) => f.id !== id)
                : [...prev, { id, name: acc.name, existingIouAccountId: acc.id }];
            if (splitMode === 'CUSTOM') {
                seedCustomSharesEqually(next, splitIncludeSelf);
            }
            return next;
        });
    };

    const handleAddInlineSplitFriend = () => {
        const clean = newFriendNameInput.trim();
        if (!clean) return;
        Keyboard.dismiss();

        const lower = clean.toLowerCase();
        if (splitFriends.some((f) => f.name.trim().toLowerCase() === lower)) {
            showActionFeedback(`${clean} is already in this split.`);
            return;
        }

        const matchedIou = iouAccounts.find((a) => a.name.trim().toLowerCase() === lower);
        const newEntry = matchedIou
            ? { id: `iou-${matchedIou.id}`, name: matchedIou.name, existingIouAccountId: matchedIou.id }
            : { id: `tmp-${Date.now()}-${Math.floor(Math.random() * 1000)}`, name: clean, existingIouAccountId: null };

        setSplitFriends((prev) => {
            const next = [...prev, newEntry];
            if (splitMode === 'CUSTOM') {
                seedCustomSharesEqually(next, splitIncludeSelf);
            }
            return next;
        });
        setNewFriendNameInput('');
        setNewFriendInputKey((k) => k + 1);
    };

    const handleRemoveSplitFriend = (id: string) => {
        setSplitFriends((prev) => {
            const next = prev.filter((f) => f.id !== id);
            if (splitMode === 'CUSTOM') {
                seedCustomSharesEqually(next, splitIncludeSelf);
            }
            return next;
        });
    };

    const handleSwitchSplitMode = (mode: 'EQUAL' | 'CUSTOM') => {
        setSplitMode(mode);
        if (mode === 'CUSTOM') {
            seedCustomSharesEqually(splitFriends, splitIncludeSelf);
        }
    };

    const handleConfirmOneTimeSplit = async (resolutions: OneTimeSplitResolution[]) => {
        if (!isMounted.current || savingRef.current || isSaving) return;
        if (!selectedAccountId) {
            Alert.alert('Missing Info', 'Please select an account.');
            return;
        }

        const numericAmount = parseFloat(amount);
        savingRef.current = true;
        setIsSaving(true);
        try {
            const res = await recordOneTimeSplitBill({
                title: title.trim(),
                totalAmount: numericAmount,
                yourShare: splitBreakdown.yourShare,
                sourceAccountId: selectedAccountId,
                categoryId: selectedCategoryId,
                notes: notes.trim() || null,
                imageUri,
                date: date.toISOString(),
                affectsBalance,
                currencySymbol,
                participants: resolutions.map((r) => ({
                    name: r.name,
                    amount: r.amount,
                    existingIouAccountId: r.existingIouAccountId ?? null,
                    settlement: r.settlement,
                    receivedAccountId: r.receivedAccountId,
                })),
            });
            void playMajorFeedback('transaction');
            setIsOneTimeSplitModalVisible(false);
            const parts: string[] = [];
            if (res.expenseTxId) parts.push(`Expense ${formatAmount(splitBreakdown.yourShare)}`);
            if (res.iouAccountsUsed.length > 0) {
                parts.push(
                    `${res.iouAccountsUsed.length} IOU${res.iouAccountsUsed.length > 1 ? 's' : ''}${res.createdIouAccounts.length > 0 ? ` (${res.createdIouAccounts.length} new)` : ''}`
                );
            }
            if (res.paidNowSameAccountCount + res.paidNowOtherAccountCount > 0) {
                parts.push(`${res.paidNowSameAccountCount + res.paidNowOtherAccountCount} paid now`);
            }
            showActionFeedback(`Split saved: ${parts.join(' • ')}`);
            if (isMounted.current) router.back();
        } catch (error: any) {
            if (isMounted.current) {
                console.error('One-Time Split Save Error:', error);
                Alert.alert('Split Error', error?.message || 'Failed to save split bill.');
                setIsSaving(false);
            }
        } finally {
            savingRef.current = false;
        }
    };

    const handleTitleChange = (newTitle: string) => {
        setTitle(newTitle);
        if (!hasManuallySelectedCategory) {
            const clean = newTitle.trim();
            if (clean.length >= 2) {
                const predicted = predictCategoryForTitle(clean, categories);
                if (predicted) {
                    setSelectedCategoryId(predicted.id);
                    setAutoCategorizedName(predicted.name);
                } else if (autoCategorizedName) {
                    setSelectedCategoryId(null);
                    setAutoCategorizedName(null);
                }
            } else if (autoCategorizedName) {
                setSelectedCategoryId(null);
                setAutoCategorizedName(null);
            }
        }
    };

    const handleIouToggle = (val: boolean) => {
        Keyboard.dismiss();
        setIsIouMode(val);
        setShowSingleAccountSelector(false);
        setShowIouSourceSelector(false);
        if (val) {
            setIsOneTimeSplitModalVisible(false);
            // Switching to IOU mode
            if (iouAccounts.length > 0 && !preselectedIouAccountId) {
                setSelectedAccountId(iouAccounts[0].id);
            }
            if (realAccounts.length > 0) {
                setIouSourceAccountId(realAccounts[0].id);
            }
        } else {
            // Switching to normal mode
            setIouSourceAccountId(null);
            if (realAccounts.length > 0) {
                setSelectedAccountId(realAccounts[0].id);
            } else {
                setSelectedAccountId(null);
            }
        }
    };

    const handleSave = async () => {
        Keyboard.dismiss();
        if (savingRef.current || isSaving) {
            showActionFeedback('Saving transaction, please wait...');
            return;
        }

        if (!title.trim() || !amount) {
            Alert.alert('Missing Info', 'Please fill in a title and amount.');
            return;
        }

        const numericAmount = parseFloat(amount);
        if (isNaN(numericAmount) || numericAmount <= 0) {
            Alert.alert('Invalid Amount', 'Please enter a valid number greater than zero.');
            return;
        }

        // --- IOU Mode Save ---
        if (isIouMode) {
            if (!selectedAccountId) {
                Alert.alert('Missing Info', 'Please select a person (IOU account).');
                return;
            }
            if (type === 'EXPENSE' && !iouSourceAccountId) {
                Alert.alert('Missing Info', 'Please select which of your accounts you paid from.');
                return;
            }

            // Check source balance for "I Paid for Them"
            if (type === 'EXPENSE' && iouSourceAccountId && !editingTx) {
                const srcAcc = accounts.find(a => a.id === iouSourceAccountId);
                if (srcAcc && numericAmount > srcAcc.balance) {
                    Alert.alert(
                        'Low Balance',
                        `This exceeds your recorded balance for ${srcAcc.name} (${formatAmount(srcAcc.balance)}). Proceed anyway?`,
                        [
                            { text: 'Cancel', style: 'cancel' },
                            { text: 'Proceed', onPress: () => handleIouSaveFlow(numericAmount) }
                        ]
                    );
                    return;
                }
            }

            await handleIouSaveFlow(numericAmount);
            return;
        }

        // --- Normal Mode Save ---
        if (!selectedAccountId) {
            Alert.alert('Missing Info', 'Please select an account.');
            return;
        }

        // --- One-Time Split Bill Review & QR Modal ---
        if (isSplitActive) {
            if (splitBreakdown.hasZeroFriend) {
                Alert.alert('Check Split Amounts', 'Every friend in the split needs a share greater than zero (or remove them).');
                return;
            }
            if (!splitBreakdown.isExact) {
                const msg = splitBreakdown.remainingMinor > 0
                    ? `Please allocate the remaining ${formatAmount(splitBreakdown.remainingAmount)} so shares match ${formatAmount(numericAmount)}.`
                    : `Assigned shares exceed ${formatAmount(numericAmount)} by ${formatAmount(splitBreakdown.remainingAmount)}.`;
                Alert.alert('Check Split Amounts', msg);
                return;
            }
            const srcAcc = realAccounts.find((a) => a.id === selectedAccountId);
            if (affectsBalance && srcAcc && numericAmount > srcAcc.balance) {
                Alert.alert(
                    'Low Balance',
                    `The full bill (${formatAmount(numericAmount)}) exceeds your recorded balance for ${srcAcc.name} (${formatAmount(srcAcc.balance)}). Continue to split & QR?`,
                    [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Continue', onPress: () => setIsOneTimeSplitModalVisible(true) },
                    ]
                );
                return;
            }
            setIsOneTimeSplitModalVisible(true);
            return;
        }

        savingRef.current = true;
        setIsSaving(true);
        const finalNotes = notes.trim() || null;

        const executeDatabaseWrite = async (finalCategoryId: number | null) => {
            if (!isMounted.current) return;

            try {
                if (editingTx) {
                    await updateTransaction(
                        editingTx.id, numericAmount, type, selectedAccountId!, title.trim(), date.toISOString(), finalCategoryId, imageUri, finalNotes, affectsBalance
                    );
                } else {
                    await addTransaction(
                        numericAmount, type, selectedAccountId!, title.trim(), finalCategoryId, finalNotes, imageUri, date.toISOString(), 0, affectsBalance
                    );
                    void playMajorFeedback('transaction');
                }

                if (isMounted.current) router.back();
            } catch (error: any) {
                if (isMounted.current) {
                    console.error("Save Error:", error);
                    Alert.alert('Database Error', 'Failed to save transaction. Please try again.');
                    setIsSaving(false);
                }
            } finally {
                savingRef.current = false;
            }
        };

        await executeDatabaseWrite(selectedCategoryId);
    };

    const executeIouSave = async (numericAmount: number, overrideCategoryId?: number | null) => {
        if (!isMounted.current) return;
        if (savingRef.current) {
            showActionFeedback('Saving transaction, please wait...');
            return;
        }
        savingRef.current = true;
        setIsSaving(true);
        const finalNotes = notes.trim() || null;
        const catToSave = overrideCategoryId !== undefined ? overrideCategoryId : selectedCategoryId;

        try {
            const iouType = type === 'EXPENSE' ? 'I_PAID' : 'THEY_PAID';
            if (editingTx) {
                await updateIouTransaction(
                    editingTx.id,
                    numericAmount,
                    iouType,
                    selectedAccountId!,
                    type === 'EXPENSE' ? iouSourceAccountId : null,
                    title.trim(),
                    date.toISOString(),
                    finalNotes,
                    imageUri,
                    catToSave
                );
            } else {
                await addIouTransaction(
                    numericAmount,
                    iouType,
                    selectedAccountId!,
                    type === 'EXPENSE' ? iouSourceAccountId : null,
                    title.trim(),
                    finalNotes,
                    imageUri,
                    date.toISOString(),
                    catToSave
                );
                void playMajorFeedback('transaction');
            }
            if (isMounted.current) router.back();
        } catch (error: any) {
            if (isMounted.current) {
                console.error("IOU Save Error:", error);
                Alert.alert('Error', error.message || 'Failed to save IOU transaction.');
                setIsSaving(false);
            }
        } finally {
            savingRef.current = false;
        }
    };

    const handleIouSaveFlow = async (numericAmount: number) => {
        await executeIouSave(numericAmount, selectedCategoryId);
    };

    const navigateSafely = (screenName: string) => {
        Keyboard.dismiss();
        const navDelay = setTimeout(() => { 
            if (isMounted.current) navigateToScreen(screenName); 
        }, 50);
        timeoutRefs.current.push(navDelay);
    };

    if (isLoadingData) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <ActivityIndicator size="large" color={colors.primary} />
            </View>
        );
    }

    return (
        <>
            <KeyboardAwareScrollView 
                style={styles.container} 
                contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 24) + 64 }}
                showsVerticalScrollIndicator={false} 
                keyboardShouldPersistTaps="handled"
                bottomOffset={68}
            >
            
            <View style={{ marginBottom: 20, marginTop: 4 }}>
                <NativeSegmentedControl
                    value={type}
                    onValueChange={(nextVal) => {
                        if (nextVal === 'TRANSFER') {
                            Keyboard.dismiss();
                            router.replace({
                                pathname: APP_ROUTES.ADD_TRANSFER,
                                params: toRouteParams({
                                    amount: amount.trim() || undefined,
                                    title: title.trim() || undefined,
                                }),
                            });
                            return;
                        }
                        setType(nextVal as TransactionType);
                    }}
                    options={
                        isIouMode || editingTx
                            ? [
                                  {
                                      value: 'EXPENSE',
                                      label: isIouMode ? 'I Paid for Them' : t('addTransaction.expense'),
                                      activeContainerColor: isIouMode ? '#6366f1' : colors.error,
                                      activeContentColor: '#ffffff',
                                      disabled: isSaving || isLoadingData,
                                  },
                                  {
                                      value: 'INCOME',
                                      label: isIouMode ? 'They Paid for Me' : t('addTransaction.income'),
                                      activeContainerColor: isIouMode ? '#f59e0b' : colors.success,
                                      activeContentColor: '#ffffff',
                                      disabled: isSaving || isLoadingData,
                                  },
                              ]
                            : [
                                  {
                                      value: 'EXPENSE',
                                      label: t('addTransaction.expense'),
                                      activeContainerColor: colors.error,
                                      activeContentColor: '#ffffff',
                                      disabled: isSaving || isLoadingData,
                                  },
                                  {
                                      value: 'INCOME',
                                      label: t('addTransaction.income'),
                                      activeContainerColor: colors.success,
                                      activeContentColor: '#ffffff',
                                      disabled: isSaving || isLoadingData,
                                  },
                                  {
                                      value: 'TRANSFER',
                                      label: t('transfer.transferFunds'),
                                      activeContainerColor: '#8b5cf6',
                                      activeContentColor: '#ffffff',
                                      disabled: isSaving || isLoadingData,
                                  },
                              ]
                    }
                />
            </View>

            {/* --- IOU Mode Banner --- */}
            {isIouMode && (
                <View style={[styles.iouBanner, { backgroundColor: isDark ? '#1e1a38' : '#f5f3ff', borderColor: isDark ? '#3730a3' : '#e0e7ff' }]}>
                    <GlassSheenOverlay borderRadius={14} variant="subtle" />
                    <View style={styles.iouBannerContent}>
                        <MaterialCommunityIcons 
                            name={type === 'EXPENSE' ? 'account-arrow-right' : 'account-arrow-left'} 
                            size={20} 
                            color={type === 'EXPENSE' ? '#6366f1' : '#f59e0b'} 
                        />
                        <Text style={[styles.iouBannerText, { color: isDark ? '#c7d2fe' : '#4338ca' }]}>
                            {type === 'EXPENSE' 
                                ? 'Your account will be debited and their IOU balance will increase (they owe you). Not added to personal expenses or budgets.'
                                : 'Your accounts are NOT affected. Their IOU balance will decrease (you owe them). Recorded as your expense.'}
                        </Text>
                    </View>
                </View>
            )}

            <View style={styles.formCard}>
                <GlassSheenOverlay borderRadius={16} variant="subtle" />
                <Card.Content style={{ gap: 16 }}>
                    <TextInput 
                        label={isIouMode ? "Reason (e.g. Dinner, Movie Tickets)" : t('addTransaction.description')} 
                        defaultValue={initialTitle}
                        onChangeText={handleTitleChange}
                        mode="outlined" 
                        autoCorrect={false}
                        spellCheck={false}
                        textColor={colors.text}
                        outlineColor={colors.border}
                        activeOutlineColor={isIouMode ? '#6366f1' : (type === 'EXPENSE' ? colors.error : colors.success)}
                        style={{ backgroundColor: colors.surfaceVariant }}
                        disabled={isSaving || isLoadingData}
                    />
                    
                    <TextInput 
                        label={t('addTransaction.amount')} 
                        defaultValue={initialAmount}
                        onChangeText={setAmount} 
                        keyboardType="numeric" 
                        mode="outlined" 
                        autoCorrect={false}
                        spellCheck={false}
                        textColor={colors.text}
                        outlineColor={colors.border}
                        activeOutlineColor={isIouMode ? '#6366f1' : (type === 'EXPENSE' ? colors.error : colors.success)}
                        left={<TextInput.Affix text={currencySymbol} />} 
                        style={{ backgroundColor: colors.surfaceVariant }}
                        disabled={isSaving || isLoadingData}
                    />

                    <Button 
                        mode="outlined" icon="calendar" 
                        onPress={() => { Keyboard.dismiss(); setShowDatePicker(true); }} 
                        textColor={colors.text} 
                        style={{ borderColor: colors.border, borderRadius: 8, paddingVertical: 4, backgroundColor: colors.surfaceVariant }}
                        disabled={isSaving || isLoadingData}
                    >
                        {date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                    </Button>
                </Card.Content>
            </View>
            
            {showDatePicker && (
                <NativeDateTimePicker 
                    value={date} mode="date" display="default" 
                    onValueChange={(_event, selectedDate) => { 
                        setShowDatePicker(false); 
                        if (selectedDate) {
                            const newDate = new Date(selectedDate);
                            newDate.setHours(date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds());
                            setDate(newDate);
                        }
                    }}
                    onDismiss={() => setShowDatePicker(false)}
                />
            )}

            {/* --- PERSON (IOU) PICKER --- shown in IOU mode */}
            {isIouMode && (
                <View style={styles.sectionContainer}>
                    <View style={styles.headerRow}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <MaterialCommunityIcons name="account-circle-outline" size={18} color="#6366f1" />
                            <Text variant="titleMedium" style={[styles.label, { color: '#6366f1' }]}>Person (IOU)</Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <View style={[styles.iouBadge, { backgroundColor: isDark ? '#2e1c4a' : '#eef2ff' }]}>
                                <MaterialCommunityIcons name="handshake-outline" size={12} color="#6366f1" />
                                <Text style={styles.iouBadgeText}>IOU MODE</Text>
                            </View>
                            <NativeSwitch value={isIouMode} onValueChange={handleIouToggle} color="#6366f1" disabled={isSaving || isLoadingData} />
                        </View>
                    </View>
                    
                    {iouAccounts.length === 0 ? (
                        <View style={[styles.emptyAccountBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
                            <MaterialCommunityIcons name="account-plus-outline" size={24} color={colors.textMuted} style={{ marginBottom: 4 }} />
                            <Text style={{ color: colors.textSecondary, marginBottom: 8, textAlign: 'center' }}>No IOU people added yet. Create a person to track debts.</Text>
                            <Button mode="contained" buttonColor="#6366f1" textColor="#fff" compact onPress={() => navigateSafely('AddAccount')}>+ Add Person</Button>
                        </View>
                    ) : (
                        <>
                            <View style={styles.wrapContainer}>
                                {iouAccounts.map((acc: Account) => {
                                    const isSelected = selectedAccountId === acc.id;
                                    const balText = formatAmount(acc.balance, { prefixSign: true });
                                    const balColor = acc.balance > 0 ? colors.success : acc.balance < 0 ? colors.error : colors.textMuted;
                                    return (
                                        <Chip 
                                            key={acc.id} selected={isSelected} 
                                            onPress={() => { Keyboard.dismiss(); setSelectedAccountId(acc.id); }} 
                                            style={[styles.iouChip, { backgroundColor: isDark ? colors.surfaceElevated : '#eef2ff', borderColor: isDark ? colors.border : '#c7d2fe' }, isSelected && { backgroundColor: '#6366f1', borderColor: '#6366f1' }]} 
                                            showSelectedOverlay
                                            icon={() => <MaterialCommunityIcons name="account" size={16} color={isSelected ? '#fff' : '#6366f1'} />}
                                            textStyle={[styles.chipText, { color: isSelected ? '#fff' : colors.text }, isSelected && { fontWeight: 'bold' }]}
                                            disabled={isSaving}
                                        >
                                            {acc.name} <Text style={{ fontSize: 11, fontWeight: '700', color: isSelected ? '#e0e0ff' : balColor }}>{balText}</Text>
                                        </Chip>
                                    );
                                })}
                            </View>
                            <TouchableOpacity style={{ marginTop: 12, alignSelf: 'flex-start' }} onPress={() => navigateSafely('AddAccount')} disabled={isSaving}>
                                <Text style={{ color: '#6366f1', fontWeight: 'bold', fontSize: 13 }}>+ Add new person</Text>
                            </TouchableOpacity>
                        </>
                    )}
                </View>
            )}

            {/* --- SOURCE ACCOUNT PICKER --- shown only in IOU mode + "I Paid for Them" */}
            {isIouMode && type === 'EXPENSE' && (
                <View style={styles.sectionContainer}>
                    <View style={styles.headerRow}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <MaterialCommunityIcons name="wallet-outline" size={18} color={colors.error} />
                            <Text variant="titleMedium" style={[styles.label, { color: colors.error }]}>Paid From</Text>
                        </View>
                    </View>
                    
                    {accountSystemMode === 'SINGLE' ? (
                        realAccounts.length === 0 ? (
                            <View style={[styles.emptyAccountBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
                                <Text style={{ color: colors.textSecondary, marginBottom: 8 }}>No bank/cash accounts found.</Text>
                                <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} compact onPress={() => navigateSafely('AddAccount')}>+ Create Account</Button>
                            </View>
                        ) : (
                            <View style={{ gap: 8 }}>
                                <View style={[styles.singleAccountCard, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                                        <AppIcon3D 
                                            name={activeIouSourceAccount?.type === 'BANK' ? 'bank' : activeIouSourceAccount?.type === 'CASH' ? 'cash' : 'wallet'} 
                                            size="medium" 
                                        />
                                        <View style={{ flex: 1 }}>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>
                                                    Personal Account
                                                </Text>
                                                {activeIouSourceAccount?.id === defaultAccount?.id ? (
                                                    <View style={[styles.defaultBadge, { backgroundColor: isDark ? colors.surfaceElevated : '#fee2e2' }]}>
                                                        <Text style={[styles.defaultBadgeText, { color: colors.error }]}>Default</Text>
                                                    </View>
                                                ) : (
                                                    <View style={[styles.defaultBadge, { backgroundColor: isDark ? colors.surfaceElevated : '#e0f2fe' }]}>
                                                        <Text style={[styles.defaultBadgeText, { color: colors.primary }]}>Selected</Text>
                                                    </View>
                                                )}
                                            </View>
                                            <Text style={{ fontSize: 12, color: colors.text, marginTop: 2 }}>
                                                Paid from: <Text style={{ fontWeight: '700' }}>{activeIouSourceAccount?.name || 'Default'}</Text>
                                                {activeIouSourceAccount && <Text style={{ color: colors.textSecondary }}> ({formatAmount(activeIouSourceAccount.balance)})</Text>}
                                            </Text>
                                            <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 1 }}>
                                                Total Personal Balance: {formatAmount(totalPersonalBalance)}
                                            </Text>
                                        </View>
                                    </View>

                                    {realAccounts.length > 1 && (
                                        <TouchableOpacity
                                            activeOpacity={0.7}
                                            disabled={isSaving}
                                            onPress={() => setShowIouSourceSelector(prev => !prev)}
                                            style={[styles.changeAccountBtn, { borderColor: colors.border, backgroundColor: isDark ? colors.surfaceElevated : '#ffffff' }]}
                                            accessibilityRole="button"
                                            accessibilityLabel="Change payment source account"
                                        >
                                            <AppIcon3D name="swap" size="xsmall" />
                                            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>
                                                {showIouSourceSelector ? 'Done' : 'Change'}
                                            </Text>
                                            <MaterialCommunityIcons 
                                                name={showIouSourceSelector ? "chevron-up" : "menu-down"} 
                                                size={16} 
                                                color={colors.primary} 
                                            />
                                        </TouchableOpacity>
                                    )}
                                </View>

                                {/* EXPANDED SOURCE PICKER FOR IOU */}
                                {realAccounts.length > 1 && showIouSourceSelector && (
                                    <View style={[styles.accountSelectorTray, { backgroundColor: colors.card, borderColor: colors.border }]}>
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, paddingHorizontal: 4 }}>
                                            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textSecondary, letterSpacing: 0.5, textTransform: 'uppercase' }}>
                                                Choose account you paid from:
                                            </Text>
                                            <Text style={{ fontSize: 10, color: colors.textMuted }}>{realAccounts.length} accounts</Text>
                                        </View>

                                        <View style={{ gap: 6 }}>
                                            {realAccounts.map((acc: Account) => {
                                                const isSelected = iouSourceAccountId === acc.id;
                                                const isDefault = defaultAccount && acc.id === defaultAccount.id;
                                                return (
                                                    <TouchableOpacity
                                                        key={acc.id}
                                                        activeOpacity={0.7}
                                                        onPress={() => {
                                                            Keyboard.dismiss();
                                                            setIouSourceAccountId(acc.id);
                                                        }}
                                                        style={[
                                                            styles.accountSelectRow,
                                                            { backgroundColor: isDark ? (themeMode === 'MIDNIGHT' ? '#121212' : colors.surfaceElevated) : '#f9fafb', borderColor: isDark ? (themeMode === 'MIDNIGHT' ? '#27272a' : colors.border) : colors.border },
                                                            isSelected && { borderColor: isDark ? '#f87171' : colors.error, backgroundColor: isDark ? 'rgba(239, 68, 68, 0.22)' : (colors.error + '10') }
                                                        ]}
                                                    >
                                                        <AppIcon3D 
                                                            name={acc.type === 'BANK' ? 'bank' : acc.type === 'CASH' ? 'cash' : acc.type === 'IOU' ? 'iou' : 'credit'} 
                                                            size="small" 
                                                        />
                                                        <View style={{ flex: 1, marginLeft: 10 }}>
                                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                                                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                                                                    {acc.name}
                                                                </Text>
                                                                {isDefault && (
                                                                    <View style={[styles.defaultBadge, { backgroundColor: isDark ? '#27272a' : '#fee2e2' }]}>
                                                                        <Text style={[styles.defaultBadgeText, { color: isDark ? '#fca5a5' : colors.error, fontSize: 9 }]}>Default</Text>
                                                                    </View>
                                                                )}
                                                            </View>
                                                            <Text style={{ fontSize: 11, color: isSelected && isDark ? '#fca5a5' : colors.textSecondary, marginTop: 1 }}>
                                                                {acc.type} • Balance: {formatAmount(acc.balance)}
                                                            </Text>
                                                        </View>
                                                        <MaterialCommunityIcons 
                                                            name={isSelected ? "radiobox-marked" : "radiobox-blank"} 
                                                            size={20} 
                                                            color={isSelected ? (isDark ? '#f87171' : colors.error) : colors.textMuted} 
                                                        />
                                                    </TouchableOpacity>
                                                );
                                            })}
                                        </View>
                                    </View>
                                )}
                            </View>
                        )
                    ) : realAccounts.length === 0 ? (
                        <View style={[styles.emptyAccountBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
                            <Text style={{ color: colors.textSecondary, marginBottom: 8 }}>No bank/cash accounts found.</Text>
                            <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} compact onPress={() => navigateSafely('AddAccount')}>+ Create Account</Button>
                        </View>
                    ) : (
                        <View style={styles.wrapContainer}>
                            {realAccounts.map((acc: Account) => {
                                const isSelected = iouSourceAccountId === acc.id;
                                return (
                                    <Chip 
                                        key={acc.id} selected={isSelected} 
                                        onPress={() => { Keyboard.dismiss(); setIouSourceAccountId(acc.id); }} 
                                        style={[
                                            styles.gridChip, 
                                            { backgroundColor: colors.chipBg }, 
                                            isSelected && { 
                                                backgroundColor: isDark ? '#dc2626' : colors.error,
                                                borderColor: isDark ? '#f87171' : colors.error,
                                                borderWidth: 1,
                                            }
                                        ]} 
                                        showSelectedOverlay
                                        icon={() => (
                                            <AppIcon3D 
                                                name={acc.type === 'BANK' ? 'bank' : acc.type === 'CASH' ? 'cash' : acc.type === 'IOU' ? 'iou' : 'credit'} 
                                                size="xsmall" 
                                            />
                                        )}
                                        textStyle={[styles.chipText, { color: isSelected ? '#ffffff' : colors.chipText }, isSelected && { fontWeight: 'bold' }]}
                                        disabled={isSaving}
                                    >
                                        {acc.name} <Text style={{ fontSize: 11, fontWeight: '600', color: isSelected ? '#fee2e2' : colors.textSecondary, opacity: isSelected ? 1 : 0.8 }}>{formatAmount(acc.balance)}</Text>
                                    </Chip>
                                );
                            })}
                        </View>
                    )}
                </View>
            )}

            {/* --- NORMAL ACCOUNT PICKER --- shown in normal mode */}
            {!isIouMode && (
                <View style={styles.sectionContainer}>
                    <View style={styles.headerRow}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text variant="titleMedium" style={styles.label}>Account</Text>
                            {accountSystemMode === 'SINGLE' && (
                                <View style={{ backgroundColor: isDark ? colors.surfaceVariant : '#ecfdf5', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                                    <Text style={{ fontSize: 10, fontWeight: '700', color: isDark ? '#4ade80' : '#15803d' }}>
                                        Single Mode
                                    </Text>
                                </View>
                            )}
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Text style={{ fontSize: 12, color: colors.textMuted, marginRight: 8, fontWeight: 'bold' }}>IOU MODE</Text>
                            <NativeSwitch value={isIouMode} onValueChange={handleIouToggle} color={colors.primary} disabled={isSaving || isLoadingData} />
                        </View>
                    </View>
                    
                    {accountSystemMode === 'SINGLE' ? (
                        realAccounts.length === 0 && !isLoadingData ? (
                            <View style={[styles.emptyAccountBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
                                <Text style={{ color: colors.textSecondary, marginBottom: 8 }}>No bank/cash accounts found.</Text>
                                <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} compact onPress={() => navigateSafely('AddAccount')}>+ Create Account</Button>
                            </View>
                        ) : (
                            <View style={{ gap: 8 }}>
                                <View style={[styles.singleAccountCard, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                                        <AppIcon3D 
                                            name={activeAccount?.type === 'BANK' ? 'bank' : activeAccount?.type === 'CASH' ? 'cash' : activeAccount?.type === 'CREDIT' ? 'credit' : 'wallet'} 
                                            size="medium" 
                                        />
                                        <View style={{ flex: 1 }}>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>
                                                    Personal Account
                                                </Text>
                                                {activeAccount?.id === defaultAccount?.id ? (
                                                    <View style={[styles.defaultBadge, { backgroundColor: isDark ? (themeMode === 'MIDNIGHT' ? '#18181b' : colors.surfaceElevated) : '#ede7f6', borderWidth: isDark ? 1 : 0, borderColor: isDark ? colors.border : 'transparent' }]}>
                                                        <Text style={[styles.defaultBadgeText, { color: isDark ? '#a5b4fc' : colors.primary }]}>Default</Text>
                                                    </View>
                                                ) : (
                                                    <View style={[styles.defaultBadge, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.25)' : '#e0f2fe', borderWidth: isDark ? 1 : 0, borderColor: isDark ? '#6366f1' : 'transparent' }]}>
                                                        <Text style={[styles.defaultBadgeText, { color: isDark ? '#818cf8' : colors.primary, fontWeight: 'bold' }]}>Selected</Text>
                                                    </View>
                                                )}
                                            </View>
                                            <Text style={{ fontSize: 12, color: colors.text, marginTop: 2 }}>
                                                {type === 'EXPENSE' ? 'Paying from' : 'Depositing into'}: <Text style={{ fontWeight: '700' }}>{activeAccount?.name || 'Default'}</Text>
                                                {activeAccount && <Text style={{ color: colors.textSecondary }}> ({formatAmount(activeAccount.balance)})</Text>}
                                            </Text>
                                            <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 1 }}>
                                                Total Personal Balance: {formatAmount(totalPersonalBalance)}
                                            </Text>
                                        </View>
                                    </View>

                                    {realAccounts.length > 1 && (
                                        <TouchableOpacity
                                            activeOpacity={0.7}
                                            disabled={isSaving}
                                            onPress={() => setShowSingleAccountSelector(prev => !prev)}
                                            style={[styles.changeAccountBtn, { borderColor: isDark ? '#6366f1' : colors.border, backgroundColor: isDark ? (themeMode === 'MIDNIGHT' ? '#121212' : colors.surfaceElevated) : '#ffffff' }]}
                                            accessibilityRole="button"
                                            accessibilityLabel="Change payment account"
                                        >
                                            <AppIcon3D name="swap" size="xsmall" />
                                            <Text style={{ fontSize: 11, fontWeight: '700', color: isDark ? '#a5b4fc' : colors.primary }}>
                                                {showSingleAccountSelector ? 'Done' : 'Change'}
                                            </Text>
                                            <MaterialCommunityIcons 
                                                name={showSingleAccountSelector ? "chevron-up" : "menu-down"} 
                                                size={16} 
                                                color={isDark ? '#a5b4fc' : colors.primary} 
                                            />
                                        </TouchableOpacity>
                                    )}
                                </View>

                                {/* EXPANDED ACCOUNT SELECTOR */}
                                {realAccounts.length > 1 && showSingleAccountSelector && (
                                    <View style={[styles.accountSelectorTray, { backgroundColor: colors.card, borderColor: isDark ? (themeMode === 'MIDNIGHT' ? '#27272a' : colors.border) : colors.border }]}>
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, paddingHorizontal: 4 }}>
                                            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textSecondary, letterSpacing: 0.5, textTransform: 'uppercase' }}>
                                                Choose account to {type === 'EXPENSE' ? 'pay from' : 'deposit into'}:
                                            </Text>
                                            <Text style={{ fontSize: 10, color: colors.textMuted }}>{realAccounts.length} accounts</Text>
                                        </View>

                                        <View style={{ gap: 6 }}>
                                            {realAccounts.map((acc: Account) => {
                                                const isSelected = selectedAccountId === acc.id;
                                                const isDefault = defaultAccount && acc.id === defaultAccount.id;
                                                return (
                                                    <TouchableOpacity
                                                        key={acc.id}
                                                        activeOpacity={0.7}
                                                        onPress={() => {
                                                            Keyboard.dismiss();
                                                            setSelectedAccountId(acc.id);
                                                        }}
                                                        style={[
                                                            styles.accountSelectRow,
                                                            { backgroundColor: isDark ? (themeMode === 'MIDNIGHT' ? '#121212' : colors.surfaceElevated) : '#f9fafb', borderColor: isDark ? (themeMode === 'MIDNIGHT' ? '#27272a' : colors.border) : colors.border },
                                                            isSelected && { borderColor: isDark ? '#818cf8' : colors.primary, backgroundColor: isDark ? 'rgba(99, 102, 241, 0.25)' : (colors.primary + '10') }
                                                        ]}
                                                    >
                                                        <AppIcon3D 
                                                            name={acc.type === 'BANK' ? 'bank' : acc.type === 'CASH' ? 'cash' : acc.type === 'IOU' ? 'iou' : 'credit'} 
                                                            size="small" 
                                                        />
                                                        <View style={{ flex: 1, marginLeft: 10 }}>
                                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                                                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                                                                    {acc.name}
                                                                </Text>
                                                                {isDefault && (
                                                                    <View style={[styles.defaultBadge, { backgroundColor: isDark ? '#27272a' : '#ede7f6' }]}>
                                                                        <Text style={[styles.defaultBadgeText, { color: isDark ? '#a5b4fc' : colors.primary, fontSize: 9 }]}>Default</Text>
                                                                    </View>
                                                                )}
                                                            </View>
                                                            <Text style={{ fontSize: 11, color: isSelected && isDark ? '#c7d2fe' : colors.textSecondary, marginTop: 1 }}>
                                                                {acc.type} • Balance: {formatAmount(acc.balance)}
                                                            </Text>
                                                        </View>
                                                        <MaterialCommunityIcons 
                                                            name={isSelected ? "radiobox-marked" : "radiobox-blank"} 
                                                            size={20} 
                                                            color={isSelected ? (isDark ? '#818cf8' : colors.primary) : colors.textMuted} 
                                                        />
                                                    </TouchableOpacity>
                                                );
                                            })}
                                        </View>
                                    </View>
                                )}
                            </View>
                        )
                    ) : visibleAccounts.length === 0 && !isLoadingData ? (
                        <View style={[styles.emptyAccountBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
                            <Text style={{ color: colors.textSecondary, marginBottom: 8 }}>No bank/cash accounts found.</Text>
                            <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} compact onPress={() => navigateSafely('AddAccount')}>+ Create Account</Button>
                        </View>
                    ) : (
                        <>
                            <View style={styles.wrapContainer}>
                                {visibleAccounts.map((acc: Account) => {
                                    const isSelected = selectedAccountId === acc.id;
                                    return (
                                        <Chip 
                                            key={acc.id} selected={isSelected} 
                                            onPress={() => { Keyboard.dismiss(); setSelectedAccountId(acc.id); }} 
                                            style={[
                                                styles.gridChip, 
                                                { backgroundColor: colors.chipBg }, 
                                                isSelected && { 
                                                    backgroundColor: isDark ? '#6366f1' : colors.primary,
                                                    borderColor: isDark ? '#818cf8' : colors.primary,
                                                    borderWidth: 1,
                                                }
                                            ]} 
                                            showSelectedOverlay
                                            icon={() => (
                                                <AppIcon3D 
                                                    name={acc.type === 'BANK' ? 'bank' : acc.type === 'CASH' ? 'cash' : acc.type === 'IOU' ? 'iou' : 'credit'} 
                                                    size="xsmall" 
                                                />
                                            )}
                                            textStyle={[
                                                styles.chipText, 
                                                { color: isSelected ? '#ffffff' : colors.chipText }, 
                                                isSelected && { fontWeight: 'bold' }
                                            ]}
                                            disabled={isSaving}
                                        >
                                            {acc.name} <Text style={{ fontSize: 11, fontWeight: '600', color: isSelected ? (isDark ? '#e0e7ff' : '#f0f0ff') : colors.textSecondary, opacity: isSelected ? 1 : 0.8 }}>{formatAmount(acc.balance)}</Text>
                                        </Chip>
                                    );
                                })}
                            </View>
                            <TouchableOpacity style={{ marginTop: 12, alignSelf: 'flex-start' }} onPress={() => navigateSafely('AddAccount')} disabled={isSaving}>
                                <Text style={{ color: colors.primary, fontWeight: 'bold', fontSize: 13 }}>+ Add new account</Text>
                            </TouchableOpacity>
                        </>
                    )}

                    <AffectBalanceToggleRow
                        mode="transaction"
                        value={affectsBalance}
                        onChange={setAffectsBalance}
                        isEditingExistingAffected={Boolean(editingTx && editingTx.affects_balance !== 0)}
                        disabled={isSaving || isLoadingData}
                        containerStyle={{ marginTop: 12 }}
                    />
                </View>
            )}

            {/* --- ONE-TIME SPLIT BILL DROPDOWN --- shown in normal Expense mode */}
            {showSplitDropdown && (
                <View style={styles.splitCard}>
                    <TouchableOpacity
                        testID="split-bill-toggle"
                        activeOpacity={0.75}
                        disabled={isSaving || isLoadingData}
                        onPress={() => {
                            Keyboard.dismiss();
                            setIsSplitExpanded((prev) => !prev);
                        }}
                        style={styles.splitHeaderRow}
                        accessibilityRole="button"
                        accessibilityLabel="Toggle one-time split bill options"
                    >
                        <View style={styles.splitIconBadge}>
                            <MaterialCommunityIcons name="call-split" size={18} color="#6366f1" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <Text style={styles.splitTitle}>Split Bill (One-Time)</Text>
                                {splitFriends.length > 0 && (
                                    <View style={styles.splitCountBadge}>
                                        <Text style={styles.splitCountBadgeText}>
                                            {splitFriends.length} friend{splitFriends.length > 1 ? 's' : ''}
                                        </Text>
                                    </View>
                                )}
                            </View>
                            <Text style={styles.splitSubtitle} numberOfLines={1}>
                                {splitFriends.length > 0 && !isSplitExpanded
                                    ? `Your share ${formatAmount(splitBreakdown.yourShare)} • Friends ${formatAmount(splitBreakdown.friendsTotal)}`
                                    : 'Split & show QR, settle later as IOU — no group needed'}
                            </Text>
                        </View>
                        <MaterialCommunityIcons
                            name={isSplitExpanded ? 'chevron-up' : 'chevron-down'}
                            size={22}
                            color={colors.textSecondary}
                        />
                    </TouchableOpacity>

                    {isSplitExpanded && (
                        <View style={styles.splitBody}>
                            <Divider style={{ backgroundColor: colors.divider, marginBottom: 12 }} />

                            {/* Include Yourself toggle */}
                            <View style={styles.splitSelfRow}>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.splitLabel}>Include yourself</Text>
                                    <Text style={styles.splitHelper}>
                                        {splitIncludeSelf
                                            ? 'Records 1 Expense for your share only'
                                            : 'Paid solely for friends (0 Expense recorded)'}
                                    </Text>
                                </View>
                                <NativeSwitch
                                    testID="split-bill-include-self"
                                    value={splitIncludeSelf}
                                    onValueChange={(nextVal) => {
                                        setSplitIncludeSelf(nextVal);
                                        if (splitMode === 'CUSTOM') {
                                            seedCustomSharesEqually(splitFriends, nextVal);
                                        }
                                    }}
                                    color="#6366f1"
                                    disabled={isSaving}
                                />
                            </View>

                            {/* Existing IOU people */}
                            {iouAccounts.length > 0 && (
                                <View style={{ marginTop: 10 }}>
                                    <Text style={styles.splitSectionLabel}>Select from IOU contacts</Text>
                                    <View style={[styles.wrapContainer, { marginTop: 4 }]}>
                                        {iouAccounts.map((acc) => {
                                            const isSelected = splitFriends.some((f) => f.id === `iou-${acc.id}`);
                                            return (
                                                <Chip
                                                    key={acc.id}
                                                    testID={`split-bill-iou-chip-${acc.id}`}
                                                    selected={isSelected}
                                                    onPress={() => handleToggleIouSplitFriend(acc)}
                                                    style={[
                                                        styles.splitFriendChip,
                                                        isSelected && styles.splitFriendChipActive,
                                                    ]}
                                                    textStyle={[
                                                        styles.chipText,
                                                        { color: isSelected ? '#ffffff' : colors.text, fontWeight: isSelected ? '700' : '500' },
                                                    ]}
                                                    icon={() => (
                                                        <MaterialCommunityIcons
                                                            name={isSelected ? 'check' : 'account-outline'}
                                                            size={15}
                                                            color={isSelected ? '#ffffff' : '#6366f1'}
                                                        />
                                                    )}
                                                    disabled={isSaving}
                                                >
                                                    {acc.name}
                                                </Chip>
                                            );
                                        })}
                                    </View>
                                </View>
                            )}

                            {/* Add inline one-time friend */}
                            <View style={{ marginTop: 10 }}>
                                <Text style={styles.splitSectionLabel}>Add friend name</Text>
                                <View style={styles.splitAddRow}>
                                    <RNTextInput
                                        key={`split-friend-input-${newFriendInputKey}`}
                                        testID="split-bill-add-friend-input"
                                        defaultValue=""
                                        onChangeText={setNewFriendNameInput}
                                        onSubmitEditing={handleAddInlineSplitFriend}
                                        placeholder="e.g. Rohan, Priya..."
                                        placeholderTextColor={colors.textMuted}
                                        style={styles.splitAddInput}
                                        autoCorrect={false}
                                        spellCheck={false}
                                        returnKeyType="done"
                                        editable={!isSaving}
                                    />
                                    <TouchableOpacity
                                        testID="split-bill-add-friend-btn"
                                        activeOpacity={0.8}
                                        onPress={handleAddInlineSplitFriend}
                                        disabled={isSaving || !newFriendNameInput.trim()}
                                        style={[
                                            styles.splitAddBtn,
                                            { opacity: !newFriendNameInput.trim() ? 0.5 : 1 },
                                        ]}
                                    >
                                        <MaterialCommunityIcons name="plus" size={16} color="#ffffff" />
                                        <Text style={styles.splitAddBtnText}>Add</Text>
                                    </TouchableOpacity>
                                </View>
                            </View>

                            {/* Selected inline friends (removable) */}
                            {splitFriends.some((f) => !f.existingIouAccountId) && (
                                <View style={[styles.wrapContainer, { marginTop: 8 }]}>
                                    {splitFriends
                                        .filter((f) => !f.existingIouAccountId)
                                        .map((f) => (
                                            <Chip
                                                key={f.id}
                                                onClose={() => handleRemoveSplitFriend(f.id)}
                                                style={styles.splitTempChip}
                                                textStyle={{ fontSize: 12, color: isDark ? '#e0e7ff' : '#3730a3', fontWeight: '600' }}
                                                disabled={isSaving}
                                            >
                                                {f.name}
                                            </Chip>
                                        ))}
                                </View>
                            )}

                            {/* Split Mode & Live Shares */}
                            {splitFriends.length > 0 && (
                                <View style={{ marginTop: 12, gap: 10 }}>
                                    <View style={styles.splitModeRow}>
                                        <TouchableOpacity
                                            testID="split-bill-mode-equal"
                                            activeOpacity={0.8}
                                            onPress={() => handleSwitchSplitMode('EQUAL')}
                                            style={[
                                                styles.splitModePill,
                                                splitMode === 'EQUAL' && styles.splitModePillActive,
                                            ]}
                                        >
                                            <Text
                                                style={[
                                                    styles.splitModePillText,
                                                    splitMode === 'EQUAL' && { color: '#ffffff' },
                                                ]}
                                            >
                                                Equal Split
                                            </Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            testID="split-bill-mode-custom"
                                            activeOpacity={0.8}
                                            onPress={() => handleSwitchSplitMode('CUSTOM')}
                                            style={[
                                                styles.splitModePill,
                                                splitMode === 'CUSTOM' && styles.splitModePillActive,
                                            ]}
                                        >
                                            <Text
                                                style={[
                                                    styles.splitModePillText,
                                                    splitMode === 'CUSTOM' && { color: '#ffffff' },
                                                ]}
                                            >
                                                Custom Amounts
                                            </Text>
                                        </TouchableOpacity>
                                    </View>

                                    {/* Participant share list */}
                                    <View style={styles.splitShareList}>
                                        {splitIncludeSelf && (
                                            <View style={styles.splitShareRow}>
                                                <Text style={styles.splitShareName}>You (Expense)</Text>
                                                {splitMode === 'EQUAL' ? (
                                                    <Text style={styles.splitShareValue}>
                                                        {formatAmount(splitBreakdown.yourShare)}
                                                    </Text>
                                                ) : (
                                                    <View style={styles.splitCustomInputWrap}>
                                                        <Text style={styles.splitCurrencyPrefix}>{currencySymbol}</Text>
                                                        <RNTextInput
                                                            key={`split-custom-self-${splitCustomResetKey}`}
                                                            testID="split-bill-custom-self"
                                                            defaultValue={splitCustomMap.__self__ ?? ''}
                                                            onChangeText={(txt) =>
                                                                setSplitCustomMap((prev) => ({ ...prev, __self__: txt }))
                                                            }
                                                            keyboardType="numeric"
                                                            placeholder="0.00"
                                                            placeholderTextColor={colors.textMuted}
                                                            style={styles.splitCustomInput}
                                                            editable={!isSaving}
                                                        />
                                                    </View>
                                                )}
                                            </View>
                                        )}

                                        {splitBreakdown.friends.map((f) => (
                                            <View key={f.id} style={styles.splitShareRow}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                                                    <Text style={styles.splitShareName} numberOfLines={1}>
                                                        {f.name}
                                                    </Text>
                                                    <TouchableOpacity
                                                        onPress={() => handleRemoveSplitFriend(f.id)}
                                                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                                                    >
                                                        <MaterialCommunityIcons name="close-circle-outline" size={16} color={colors.textMuted} />
                                                    </TouchableOpacity>
                                                </View>
                                                {splitMode === 'EQUAL' ? (
                                                    <Text style={[styles.splitShareValue, { color: '#6366f1' }]}>
                                                        {formatAmount(f.amount)}
                                                    </Text>
                                                ) : (
                                                    <View style={styles.splitCustomInputWrap}>
                                                        <Text style={styles.splitCurrencyPrefix}>{currencySymbol}</Text>
                                                        <RNTextInput
                                                            key={`split-custom-${f.id}-${splitCustomResetKey}`}
                                                            testID={`split-bill-custom-${f.id}`}
                                                            defaultValue={splitCustomMap[f.id] ?? ''}
                                                            onChangeText={(txt) =>
                                                                setSplitCustomMap((prev) => ({ ...prev, [f.id]: txt }))
                                                            }
                                                            keyboardType="numeric"
                                                            placeholder="0.00"
                                                            placeholderTextColor={colors.textMuted}
                                                            style={styles.splitCustomInput}
                                                            editable={!isSaving}
                                                        />
                                                    </View>
                                                )}
                                            </View>
                                        ))}
                                    </View>

                                    {/* Custom validation bar */}
                                    {splitMode === 'CUSTOM' && splitBillMinor > 0 && (
                                        <View
                                            style={[
                                                styles.splitValidationBar,
                                                {
                                                    backgroundColor: splitBreakdown.isExact
                                                        ? (isDark ? 'rgba(16,185,129,0.18)' : '#dcfce7')
                                                        : (isDark ? 'rgba(245,158,11,0.18)' : '#fef3c7'),
                                                },
                                            ]}
                                        >
                                            <Text
                                                style={{
                                                    flex: 1,
                                                    fontSize: 11,
                                                    fontWeight: '700',
                                                    color: splitBreakdown.isExact
                                                        ? (isDark ? '#6ee7b7' : '#065f46')
                                                        : (isDark ? '#fcd34d' : '#92400e'),
                                                }}
                                            >
                                                {splitBreakdown.isExact
                                                    ? `Matches total ${formatAmount(fromMinorUnits(splitBillMinor))}`
                                                    : splitBreakdown.hasZeroFriend
                                                    ? 'Every friend needs a share > 0'
                                                    : splitBreakdown.remainingMinor > 0
                                                    ? `Remaining to assign: ${formatAmount(splitBreakdown.remainingAmount)}`
                                                    : `Over total by: ${formatAmount(splitBreakdown.remainingAmount)}`}
                                            </Text>
                                            <TouchableOpacity onPress={() => seedCustomSharesEqually(splitFriends, splitIncludeSelf)}>
                                                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.primary }}>
                                                    Equalize
                                                </Text>
                                            </TouchableOpacity>
                                        </View>
                                    )}

                                    <Text style={styles.splitFootNote}>
                                        1 Expense ({formatAmount(splitBreakdown.yourShare)}) • Friends ({formatAmount(splitBreakdown.friendsTotal)}) → next step shows UPI QR & Settle Later (IOU).
                                    </Text>
                                </View>
                            )}
                        </View>
                    )}
                </View>
            )}

            {/* --- CATEGORY PICKER --- available for normal transactions and IOU expenses ("They Paid for Me") */}
            <View style={styles.sectionContainer}>
                <View style={styles.headerRow}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', flex: 1 }}>
                        <Text variant="titleMedium" style={styles.label}>
                            {isIouMode 
                                ? (type === 'INCOME' ? 'Expense Category ' : 'Category ') 
                                : 'Category '}
                            <Text style={{color: isIouMode && type === 'INCOME' ? '#f59e0b' : colors.textMuted, fontSize: 12}}>
                                {isIouMode && type === 'INCOME' 
                                    ? '(Included in Expense Analysis)' 
                                    : isIouMode && type === 'EXPENSE'
                                    ? '(Optional - Not an expense)'
                                    : '(Optional)'}
                            </Text>
                        </Text>
                        {autoCategorizedName && (
                            <View style={[styles.autoCategoryBadge, { backgroundColor: isDark ? '#2e1065' : '#ede9fe' }]}>
                                <MaterialCommunityIcons name="auto-fix" size={11} color="#8b5cf6" />
                                <Text style={[styles.autoCategoryBadgeText, { color: isDark ? '#c4b5fd' : '#6d28d9' }]}>
                                    Auto: {autoCategorizedName}
                                </Text>
                            </View>
                        )}
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <TouchableOpacity
                            disabled={isSaving}
                            onPress={() => navigateSafely('ManageCategories')}
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                paddingHorizontal: 8,
                                paddingVertical: 4,
                                borderRadius: 12,
                                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
                                marginRight: 6
                            }}
                            accessibilityRole="button"
                            accessibilityLabel={t('manageCategories.sortMode')}
                        >
                            <MaterialCommunityIcons 
                                name={
                                    categorySortMode === 'MOST_EXPENSE' ? 'cash-multiple' :
                                    categorySortMode === 'MOST_TRANSACTIONS' ? 'chart-bar' :
                                    categorySortMode === 'CUSTOM' ? 'format-list-numbered' : 'sort-alphabetical-ascending'
                                } 
                                size={14} 
                                color={colors.primary} 
                                style={{ marginRight: 4 }}
                            />
                            <Text style={{ fontSize: 11, color: colors.primary, fontWeight: '600' }}>
                                {categorySortMode === 'MOST_EXPENSE' ? t('manageCategories.sortByExpense') :
                                 categorySortMode === 'MOST_TRANSACTIONS' ? t('manageCategories.sortByTransactions') :
                                 categorySortMode === 'CUSTOM' ? t('manageCategories.sortByPriority') :
                                 t('manageCategories.sortByAlphabetical')}
                            </Text>
                        </TouchableOpacity>
                        <Button mode="text" compact onPress={() => navigateSafely('AddCategory')} textColor={colors.primary} disabled={isSaving}>+ New</Button>
                    </View>
                </View>
                {isIouMode && type === 'INCOME' && (
                    <Text style={{ fontSize: 11, color: isDark ? '#fbbf24' : '#b45309', marginBottom: 8, fontStyle: 'italic' }}>
                        Since they paid for you, this will count under your selected category in Expense Analysis while tracking your IOU debt.
                    </Text>
                )}
                {isIouMode && type === 'EXPENSE' && (
                    <Text style={{ fontSize: 11, color: isDark ? '#818cf8' : '#4f46e5', marginBottom: 8, fontStyle: 'italic' }}>
                        Optional reference tag. Paying for someone else is recorded as an asset transfer (IOU loan) and is NEVER added to your personal expenses or category budgets.
                    </Text>
                )}
                    
                    {categories.length === 0 && !isLoadingData ? (
                        <HelperText type="info" visible={true}>No categories found.</HelperText>
                    ) : (
                        <View style={styles.wrapContainer}>
                            {categories.map(cat => {
                                const isSelected = selectedCategoryId === cat.id;
                                return (
                                    <Chip 
                                        key={cat.id} selected={isSelected} 
                                        onPress={() => {
                                            Keyboard.dismiss();
                                            setHasManuallySelectedCategory(true);
                                            setAutoCategorizedName(null);
                                            setSelectedCategoryId(isSelected ? null : cat.id);
                                        }} 
                                        style={[styles.gridChip, { backgroundColor: colors.chipBg }, isSelected && { backgroundColor: cat.color || colors.primary }]} 
                                        showSelectedOverlay 
                                        icon={() => (
                                            <CategoryIcon
                                                icon={cat.icon || 'folder'}
                                                size={18}
                                                color={isSelected ? '#fff' : (cat.color || colors.primary)}
                                            />
                                        )}
                                        textStyle={[styles.chipText, { color: isSelected ? '#fff' : colors.chipText }, isSelected && { fontWeight: 'bold' }]}
                                        disabled={isSaving}
                                    >
                                        {cat.name}
                                    </Chip>
                                );
                            })}
                        </View>
                    )}
                </View>

            <View style={styles.formCard}>
                <GlassSheenOverlay borderRadius={16} variant="subtle" />
                <Card.Content style={{ gap: 16 }}>
                    <TextInput 
                        label="Notes (Optional)" 
                        defaultValue={editingTx ? (editingTx.notes || '') : ''}
                        onChangeText={setNotes} 
                        mode="outlined" multiline numberOfLines={3}
                        autoCorrect={false}
                        spellCheck={false}
                        textColor={colors.text}
                        outlineColor={colors.border}
                        activeOutlineColor={colors.primary}
                        placeholder="Add context to this transaction..."
                        placeholderTextColor={colors.textMuted}
                        style={{ backgroundColor: colors.surfaceVariant }}
                        disabled={isSaving}
                    />
                    
                    <Divider style={{ backgroundColor: colors.divider }} />
                    
                    <Text variant="labelLarge" style={{ color: colors.textSecondary, marginBottom: -8 }}>Attached Receipt</Text>
                    <View style={{ flexDirection: 'row', gap: 12 }}>
                        <Button 
                            mode="outlined" compact icon="camera" 
                            onPress={takePhotoWithCamera} 
                            disabled={isSaving} style={{ flex: 1, borderColor: colors.border, backgroundColor: colors.surfaceVariant }} textColor={colors.text}
                        >
                            Camera
                        </Button>
                        <Button 
                            mode="outlined" compact icon="image" 
                            onPress={pickImageFromGallery} 
                            disabled={isSaving} style={{ flex: 1, borderColor: colors.border, backgroundColor: colors.surfaceVariant }} textColor={colors.text}
                        >
                            Gallery
                        </Button>
                    </View>

                    {imageUri && (
                        <View style={{ position: 'relative', marginTop: 8 }}>
                            <TouchableOpacity activeOpacity={0.8} onPress={() => setIsImageModalVisible(true)}>
                                <Image source={{ uri: imageUri }} style={{ width: '100%', height: 180, borderRadius: 12, backgroundColor: colors.surfaceVariant }} resizeMode="cover" />
                            </TouchableOpacity>
                            <IconButton 
                                icon="close-circle" iconColor={colors.error} size={26} 
                                disabled={isSaving}
                                style={{ position: 'absolute', top: -10, right: -10, backgroundColor: colors.surface, elevation: 2 }} 
                                onPress={() => setImageUri(null)} 
                            />
                        </View>
                    )}
                </Card.Content>
            </View>

            <Button 
                testID="add-transaction-save-btn"
                mode="contained" 
                onPress={handleSave} 
                style={[styles.button, { backgroundColor: (isIouMode || isSplitActive) ? '#6366f1' : (type === 'EXPENSE' ? colors.error : colors.success) }]}
                textColor="#fff"
                loading={isSaving || isLoadingData}
                disabled={isSaving || isLoadingData || accounts.length === 0} 
            >
                {isSaving
                    ? t('common.loading')
                    : editingTx
                    ? t('addTransaction.saveTransaction')
                    : isIouMode
                    ? 'Record IOU'
                    : isSplitActive
                    ? 'Split Bill & Show QR'
                    : t('addTransaction.saveTransaction')}
            </Button>
            {!editingTx && !isIouMode && (
                <RelatedScreenLink
                    testID="add-transaction-schedule-link"
                    icon="calendar-clock"
                    prompt="Repeating bill or monthly salary?"
                    actionLabel="Schedule Payment"
                    onPress={() => router.push(APP_ROUTES.ADD_SCHEDULE)}
                    style={{ marginTop: 12 }}
                />
            )}
            
            <View style={{ height: 60 }} />

            {/* FULL SCREEN IMAGE MODAL */}
            <Modal visible={isImageModalVisible} transparent={true} animationType="fade" onRequestClose={() => setIsImageModalVisible(false)}>
                <View style={styles.modalBackground}>
                    <TouchableOpacity style={styles.closeModalArea} onPress={() => setIsImageModalVisible(false)} />
                    {imageUri && (
                        <Image source={{ uri: imageUri }} style={styles.fullScreenImage} resizeMode="contain" />
                    )}
                    <IconButton 
                        icon="close" iconColor="#fff" size={30} 
                        style={styles.closeModalButton} 
                        onPress={() => setIsImageModalVisible(false)} 
                    />
                </View>
            </Modal>

            <PayViaUpiModal
                visible={isUpiModalVisible}
                scannerVisible={isQrScannerVisible}
                onCloseUpi={() => setIsUpiModalVisible(false)}
                onOpenScanner={() => setIsQrScannerVisible(true)}
                onCloseScanner={() => setIsQrScannerVisible(false)}
                onOpenUpiFromScanner={() => setIsUpiModalVisible(true)}
                accounts={accounts}
                categories={categories}
                initialAmount={amount}
                initialTitle={title}
                initialAccountId={selectedAccountId}
                initialCategoryId={selectedCategoryId}
                onAfterLaunch={() => {
                    if (isMounted.current && router.canGoBack()) {
                        router.back();
                    }
                }}
            />
            </KeyboardAwareScrollView>
            <OneTimeSplitModal
                visible={isOneTimeSplitModalVisible}
                title={title}
                totalAmount={parseFloat(amount) || 0}
                yourShare={splitBreakdown.yourShare}
                sourceAccount={activeAccount}
                realAccounts={realAccounts}
                friends={splitBreakdown.friends}
                categoryName={selectedCategoryName}
                userUpiId={userUpiId}
                onSaveUpiId={async (newUpi) => {
                    await saveUserUpiId(newUpi);
                    if (isMounted.current) setUserUpiId(newUpi);
                }}
                isSaving={isSaving}
                onClose={() => {
                    if (!isSaving) setIsOneTimeSplitModalVisible(false);
                }}
                onConfirm={handleConfirmOneTimeSplit}
            />
            {Platform.OS !== 'web' && <KeyboardToolbar insets={insets} />}
        </>
    );
}

const createStyles = (colors: AppColors, isDark: boolean, frostedGlass = true) => StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: colors.background },
    formCard: { marginBottom: 20, ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }) },
    sectionContainer: { marginBottom: 24 },
    label: { color: colors.text, fontWeight: 'bold' },
    autoCategoryBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 8,
        marginLeft: 8,
    },
    autoCategoryBadgeText: {
        fontSize: 10,
        fontWeight: '800',
    },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
    gridChip: { backgroundColor: colors.chipBg, margin: 4, borderRadius: 8 },
    iouChip: { backgroundColor: isDark ? colors.surfaceElevated : '#eef2ff', margin: 4, borderRadius: 10, borderWidth: 1, borderColor: isDark ? colors.border : '#c7d2fe' },
    wrapContainer: { flexDirection: 'row', flexWrap: 'wrap', marginTop: -4, marginLeft: -4 },
    chipText: { fontSize: 13 },
    button: { marginTop: 8, paddingVertical: 8, borderRadius: 12 },
    
    iouBanner: { backgroundColor: isDark ? '#1e1a38' : '#f5f3ff', borderRadius: 12, marginBottom: 20, elevation: 0, borderWidth: 1, borderColor: isDark ? '#3730a3' : '#e0e7ff' },
    iouBannerContent: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 10 },
    iouBannerText: { flex: 1, fontSize: 12, color: '#4338ca', lineHeight: 17 },

    iouBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: isDark ? '#2e1c4a' : '#eef2ff', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, marginRight: 4 },
    iouBadgeText: { fontSize: 10, color: '#6366f1', fontWeight: '800', letterSpacing: 0.5 },

    emptyAccountBox: { alignItems: 'center', backgroundColor: colors.card, padding: 20, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
    
    // Single Mode Account Selection Styles
    singleAccountCard: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    defaultBadge: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 6,
    },
    defaultBadgeText: {
        fontSize: 10,
        fontWeight: '700',
    },
    changeAccountBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 6,
        borderRadius: 8,
        borderWidth: 1,
        gap: 3,
        marginLeft: 8,
    },
    accountSelectorTray: {
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        marginTop: 2,
    },
    accountSelectRow: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 10,
        borderRadius: 10,
        borderWidth: 1,
    },

    // Modal Styles
    modalBackground: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.95)', justifyContent: 'center', alignItems: 'center' },
    fullScreenImage: { width: '100%', height: '80%' },
    closeModalArea: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
    closeModalButton: { position: 'absolute', top: 40, right: 20, backgroundColor: 'rgba(255,255,255,0.2)' },

    // One-Time Split Bill Dropdown Styles
    splitCard: {
        marginBottom: 24,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: isDark ? '#3730a3' : '#c7d2fe',
        backgroundColor: isDark ? '#1a182d' : '#f5f3ff',
        overflow: 'hidden',
    },
    splitHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        padding: 12,
    },
    splitIconBadge: {
        width: 34,
        height: 34,
        borderRadius: 10,
        backgroundColor: isDark ? 'rgba(99,102,241,0.25)' : '#e0e7ff',
        alignItems: 'center',
        justifyContent: 'center',
    },
    splitTitle: {
        fontSize: 14,
        fontWeight: '800',
        color: colors.text,
    },
    splitCountBadge: {
        backgroundColor: '#6366f1',
        borderRadius: 8,
        paddingHorizontal: 7,
        paddingVertical: 1,
    },
    splitCountBadgeText: {
        fontSize: 10,
        fontWeight: '800',
        color: '#ffffff',
    },
    splitSubtitle: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 1,
    },
    splitBody: {
        paddingHorizontal: 12,
        paddingBottom: 14,
    },
    splitSelfRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
    },
    splitLabel: {
        fontSize: 13,
        fontWeight: '700',
        color: colors.text,
    },
    splitHelper: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 1,
    },
    splitSectionLabel: {
        fontSize: 11,
        fontWeight: '700',
        color: colors.textSecondary,
        letterSpacing: 0.3,
        marginBottom: 4,
    },
    splitFriendChip: {
        margin: 3,
        borderRadius: 10,
        backgroundColor: isDark ? colors.surfaceElevated : '#ffffff',
        borderWidth: 1,
        borderColor: isDark ? colors.border : '#c7d2fe',
    },
    splitFriendChipActive: {
        backgroundColor: '#6366f1',
        borderColor: '#6366f1',
    },
    splitTempChip: {
        margin: 3,
        borderRadius: 10,
        backgroundColor: isDark ? 'rgba(99,102,241,0.28)' : '#e0e7ff',
    },
    splitAddRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    splitAddInput: {
        flex: 1,
        borderWidth: 1,
        borderColor: isDark ? '#3f3f5a' : '#c7d2fe',
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 8,
        fontSize: 13,
        color: colors.text,
        backgroundColor: isDark ? '#121220' : '#ffffff',
    },
    splitAddBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: '#6366f1',
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 9,
    },
    splitAddBtnText: {
        color: '#ffffff',
        fontSize: 12,
        fontWeight: '800',
    },
    splitModeRow: {
        flexDirection: 'row',
        gap: 8,
    },
    splitModePill: {
        flex: 1,
        paddingVertical: 7,
        borderRadius: 10,
        alignItems: 'center',
        backgroundColor: isDark ? '#121220' : '#ffffff',
        borderWidth: 1,
        borderColor: isDark ? '#3f3f5a' : '#c7d2fe',
    },
    splitModePillActive: {
        backgroundColor: '#6366f1',
        borderColor: '#6366f1',
    },
    splitModePillText: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.textSecondary,
    },
    splitShareList: {
        backgroundColor: isDark ? '#121220' : '#ffffff',
        borderRadius: 12,
        borderWidth: 1,
        borderColor: isDark ? '#303048' : '#e0e7ff',
        paddingHorizontal: 12,
        paddingVertical: 6,
        gap: 6,
    },
    splitShareRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 4,
        gap: 8,
    },
    splitShareName: {
        fontSize: 13,
        fontWeight: '600',
        color: colors.text,
    },
    splitShareValue: {
        fontSize: 14,
        fontWeight: '800',
        color: colors.text,
    },
    splitCustomInputWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: isDark ? '#3f3f5a' : '#c7d2fe',
        borderRadius: 8,
        paddingHorizontal: 8,
        backgroundColor: isDark ? '#1a182d' : '#f8fafc',
        minWidth: 104,
    },
    splitCurrencyPrefix: {
        fontSize: 13,
        fontWeight: '700',
        color: colors.textSecondary,
        marginRight: 4,
    },
    splitCustomInput: {
        flex: 1,
        paddingVertical: 4,
        fontSize: 13,
        fontWeight: '700',
        color: colors.text,
        textAlign: 'right',
    },
    splitValidationBar: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        borderRadius: 10,
        paddingHorizontal: 10,
        paddingVertical: 7,
    },
    splitFootNote: {
        fontSize: 11,
        lineHeight: 15,
        color: isDark ? '#c7d2fe' : '#4338ca',
        fontWeight: '600',
    },
});