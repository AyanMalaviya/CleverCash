// src/screens/CurrencySettingsScreen.tsx
import React, { useState, useMemo } from 'react';
import { StyleSheet, View, ScrollView, TouchableOpacity, FlatList, TextInput as RNTextInput, useWindowDimensions } from 'react-native';
import { Card, Text, Dialog, Portal, Button, Divider, RadioButton } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { useCurrency } from '../context/CurrencyContext';
import { AppIcon3D } from '../components/AppIcon3D';

export default function CurrencySettingsScreen({ navigation }: any) {
    const insets = useSafeAreaInsets();
    const { colors, isDark } = useAppTheme();
    const { t } = useLanguage();
    const { height: windowHeight } = useWindowDimensions();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const {
        currency,
        currencyCode,
        currencySymbol,
        numberFormat,
        decimalFormat,
        symbolPlacement,
        supportedCurrencies,
        formatAmount,
        setCurrencyCode,
        setNumberFormat,
        setDecimalFormat,
        setSymbolPlacement,
    } = useCurrency();

    const [showCurrencyModal, setShowCurrencyModal] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    const filteredCurrencies = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return supportedCurrencies;
        return supportedCurrencies.filter(
            c => c.code.toLowerCase().includes(q) ||
                 c.name.toLowerCase().includes(q) ||
                 c.symbol.toLowerCase().includes(q) ||
                 (c.nativeName && c.nativeName.toLowerCase().includes(q))
        );
    }, [supportedCurrencies, searchQuery]);

    return (
        <ScrollView
            style={styles.container}
            contentContainerStyle={[styles.contentContainer, { paddingBottom: insets.bottom + 40 }]}
            showsVerticalScrollIndicator={false}
        >
            {/* Live Interactive Preview Card */}
            <Card style={[styles.card, styles.previewCard, { backgroundColor: isDark ? colors.surfaceVariant : '#f0f4ff' }]}>
                <View style={styles.previewHeader}>
                    <AppIcon3D name="sparkles" size="xsmall" customColor={colors.primary} />
                    <Text style={[styles.previewHeaderTitle, { color: colors.primary, marginLeft: 6 }]}>{t('currency.preview')}</Text>
                </View>
                <View style={styles.previewRow}>
                    <View style={styles.previewCol}>
                        <Text style={styles.previewLabel}>Large Amount</Text>
                        <Text style={[styles.previewValue, { color: colors.text }]}>{formatAmount(1254300.50)}</Text>
                    </View>
                    <View style={styles.previewCol}>
                        <Text style={styles.previewLabel}>Small Decimal</Text>
                        <Text style={[styles.previewValue, { color: colors.text }]}>{formatAmount(49.99)}</Text>
                    </View>
                </View>
                <View style={[styles.previewRow, { marginTop: 8 }]}>
                    <View style={styles.previewCol}>
                        <Text style={styles.previewLabel}>Expense (-)</Text>
                        <Text style={[styles.previewValue, { color: colors.error }]}>-{formatAmount(8500)}</Text>
                    </View>
                    <View style={styles.previewCol}>
                        <Text style={styles.previewLabel}>Zero / Balance</Text>
                        <Text style={[styles.previewValue, { color: colors.success }]}>{formatAmount(0)}</Text>
                    </View>
                </View>
            </Card>

            {/* Currency Selection Section */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('currency.currency')}</Text>
            </View>

            <Card style={styles.card}>
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => {
                        setSearchQuery('');
                        setShowCurrencyModal(true);
                    }}
                >
                    <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff' }]}>
                        <Text style={{ fontSize: 18, fontWeight: '900', color: colors.primary }}>
                            {currencySymbol}
                        </Text>
                    </View>
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{currency.name}</Text>
                        <Text style={styles.settingSubtitle}>
                            {currency.code} ({currencySymbol}) {currency.nativeName ? `• ${currency.nativeName}` : ''}
                        </Text>
                    </View>
                    <View style={[styles.codeBadge, { backgroundColor: isDark ? colors.surfaceVariant : '#eef2ff' }]}>
                        <Text style={[styles.codeBadgeText, { color: colors.primary }]}>{currencyCode}</Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} style={{ marginLeft: 4 }} />
                </TouchableOpacity>
            </Card>

            {/* Number System Section */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('currency.numberFormat')}</Text>
            </View>

            <Card style={styles.card}>
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setNumberFormat('INDIAN')}
                >
                    <AppIcon3D name="chart" size="small" customColor={colors.success} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('currency.indianFormat')}</Text>
                        <Text style={styles.settingSubtitle}>e.g. 1,00,000 • 12,50,000 • 1,00,00,000</Text>
                    </View>
                    <RadioButton
                        value="INDIAN"
                        status={numberFormat === 'INDIAN' ? 'checked' : 'unchecked'}
                        onPress={() => setNumberFormat('INDIAN')}
                        color={colors.primary}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setNumberFormat('INTERNATIONAL')}
                >
                    <AppIcon3D name="wallet" size="small" customColor="#2563eb" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('currency.internationalFormat')}</Text>
                        <Text style={styles.settingSubtitle}>e.g. 100,000 • 1,250,000 • 10,000,000</Text>
                    </View>
                    <RadioButton
                        value="INTERNATIONAL"
                        status={numberFormat === 'INTERNATIONAL' ? 'checked' : 'unchecked'}
                        onPress={() => setNumberFormat('INTERNATIONAL')}
                        color={colors.primary}
                    />
                </TouchableOpacity>
            </Card>

            {/* Decimal Precision Section */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('currency.decimalPlaces')}</Text>
            </View>

            <Card style={styles.card}>
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setDecimalFormat('AUTO')}
                >
                    <View style={{ flex: 1, marginRight: 12 }}>
                        <Text style={styles.settingTitle}>Auto-Trim Decimals (Recommended)</Text>
                        <Text style={styles.settingSubtitle}>Shows decimals only when non-zero (₹500 or ₹500.50)</Text>
                    </View>
                    <RadioButton
                        value="AUTO"
                        status={decimalFormat === 'AUTO' ? 'checked' : 'unchecked'}
                        onPress={() => setDecimalFormat('AUTO')}
                        color={colors.primary}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setDecimalFormat('TWO_DECIMALS')}
                >
                    <View style={{ flex: 1, marginRight: 12 }}>
                        <Text style={styles.settingTitle}>Always 2 Decimal Places</Text>
                        <Text style={styles.settingSubtitle}>Standard accounting format (₹500.00)</Text>
                    </View>
                    <RadioButton
                        value="TWO_DECIMALS"
                        status={decimalFormat === 'TWO_DECIMALS' ? 'checked' : 'unchecked'}
                        onPress={() => setDecimalFormat('TWO_DECIMALS')}
                        color={colors.primary}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setDecimalFormat('NO_DECIMALS')}
                >
                    <View style={{ flex: 1, marginRight: 12 }}>
                        <Text style={styles.settingTitle}>No Decimals (Rounded Integers)</Text>
                        <Text style={styles.settingSubtitle}>Clean whole numbers (₹500)</Text>
                    </View>
                    <RadioButton
                        value="NO_DECIMALS"
                        status={decimalFormat === 'NO_DECIMALS' ? 'checked' : 'unchecked'}
                        onPress={() => setDecimalFormat('NO_DECIMALS')}
                        color={colors.primary}
                    />
                </TouchableOpacity>
            </Card>

            {/* Symbol Placement Section */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>SYMBOL PLACEMENT</Text>
            </View>

            <Card style={styles.card}>
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setSymbolPlacement('PREFIX')}
                >
                    <View style={{ flex: 1, marginRight: 12 }}>
                        <Text style={styles.settingTitle}>Prefix Symbol (Before amount)</Text>
                        <Text style={styles.settingSubtitle}>e.g. {currencySymbol}1,500</Text>
                    </View>
                    <RadioButton
                        value="PREFIX"
                        status={symbolPlacement === 'PREFIX' ? 'checked' : 'unchecked'}
                        onPress={() => setSymbolPlacement('PREFIX')}
                        color={colors.primary}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setSymbolPlacement('SUFFIX')}
                >
                    <View style={{ flex: 1, marginRight: 12 }}>
                        <Text style={styles.settingTitle}>Suffix Symbol (After amount)</Text>
                        <Text style={styles.settingSubtitle}>e.g. 1,500 {currencySymbol}</Text>
                    </View>
                    <RadioButton
                        value="SUFFIX"
                        status={symbolPlacement === 'SUFFIX' ? 'checked' : 'unchecked'}
                        onPress={() => setSymbolPlacement('SUFFIX')}
                        color={colors.primary}
                    />
                </TouchableOpacity>
            </Card>

            {/* Searchable Currency Picker Dialog */}
            <Portal>
                <Dialog 
                    visible={showCurrencyModal} 
                    onDismiss={() => setShowCurrencyModal(false)}
                    style={[styles.currencyDialog, { maxHeight: '80%' }]}
                >
                    <Dialog.Title style={styles.dialogTitle}>Select Currency</Dialog.Title>
                    <Dialog.Content style={{ paddingHorizontal: 16 }}>
                        <View style={[styles.searchBox, { backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9', borderColor: isDark ? colors.border : '#e2e8f0' }]}>
                            <MaterialCommunityIcons name="magnify" size={20} color={colors.textSecondary} />
                            <RNTextInput
                                placeholder="Search currency or country..."
                                placeholderTextColor={colors.textMuted}
                                value={searchQuery}
                                onChangeText={setSearchQuery}
                                style={[styles.searchInput, { color: colors.text }]}
                                autoCorrect={false}
                            />
                            {searchQuery.length > 0 && (
                                <TouchableOpacity onPress={() => setSearchQuery('')}>
                                    <MaterialCommunityIcons name="close-circle" size={18} color={colors.textMuted} />
                                </TouchableOpacity>
                            )}
                        </View>

                        <FlatList
                            data={filteredCurrencies}
                            keyExtractor={item => item.code}
                            style={{ maxHeight: Math.min(340, windowHeight * 0.45), marginTop: 10 }}
                            keyboardShouldPersistTaps="handled"
                            renderItem={({ item }) => {
                                const isSelected = item.code === currencyCode;
                                return (
                                    <TouchableOpacity
                                        activeOpacity={0.7}
                                        style={[
                                            styles.currencyListItem,
                                            isSelected && { backgroundColor: isDark ? colors.surfaceVariant : '#eef2ff' }
                                        ]}
                                        onPress={() => {
                                            setCurrencyCode(item.code);
                                            setShowCurrencyModal(false);
                                        }}
                                    >
                                        <View style={[styles.currencySymbolBadge, { backgroundColor: isSelected ? colors.primary : (isDark ? colors.surface : '#ffffff') }]}>
                                            <Text style={{ fontSize: 15, fontWeight: '900', color: isSelected ? '#ffffff' : colors.text }}>
                                                {item.symbol}
                                            </Text>
                                        </View>
                                        <View style={{ flex: 1, marginLeft: 12 }}>
                                            <Text style={[styles.currencyItemName, isSelected && { color: colors.primary }]}>
                                                {item.name}
                                            </Text>
                                            <Text style={styles.currencyItemSub}>
                                                {item.code} {item.nativeName ? `• ${item.nativeName}` : ''}
                                            </Text>
                                        </View>
                                        {isSelected && (
                                            <MaterialCommunityIcons name="check-circle" size={20} color={colors.primary} />
                                        )}
                                    </TouchableOpacity>
                                );
                            }}
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowCurrencyModal(false)}>Close</Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </ScrollView>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    contentContainer: {
        paddingTop: 12,
    },
    previewCard: {
        marginHorizontal: 16,
        padding: 16,
        borderRadius: 20,
    },
    previewHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginBottom: 12,
    },
    previewHeaderTitle: {
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 0.8,
    },
    previewRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
    },
    previewCol: {
        flex: 1,
    },
    previewLabel: {
        fontSize: 11,
        color: colors.textSecondary,
        fontWeight: '600',
        marginBottom: 2,
    },
    previewValue: {
        fontSize: 17,
        fontWeight: '900',
    },
    sectionHeaderArea: {
        paddingHorizontal: 20,
        paddingTop: 18,
        paddingBottom: 8,
    },
    sectionHeaderText: {
        color: colors.textSecondary,
        fontWeight: 'bold',
        fontSize: 11,
        textTransform: 'uppercase',
        letterSpacing: 1,
    },
    card: {
        marginHorizontal: 16,
        borderRadius: 18,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: isDark ? colors.border : '#e2e8f0',
        elevation: 1,
        overflow: 'hidden',
    },
    settingItemRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    iconBox: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    settingTitle: {
        fontSize: 14,
        fontWeight: '700',
        color: colors.text,
    },
    settingSubtitle: {
        fontSize: 11.5,
        color: colors.textSecondary,
        marginTop: 2,
        lineHeight: 15,
    },
    divider: {
        marginHorizontal: 16,
        backgroundColor: isDark ? colors.border : '#f1f5f9',
    },
    codeBadge: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
    },
    codeBadgeText: {
        fontSize: 12,
        fontWeight: '800',
    },
    currencyDialog: {
        borderRadius: 20,
        backgroundColor: colors.surface,
    },
    dialogTitle: {
        fontSize: 17,
        fontWeight: '800',
        color: colors.text,
    },
    searchBox: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        borderRadius: 12,
        borderWidth: 1,
        height: 42,
    },
    searchInput: {
        flex: 1,
        marginLeft: 8,
        fontSize: 13,
        paddingVertical: 0,
    },
    currencyListItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 10,
        paddingHorizontal: 10,
        borderRadius: 12,
        marginBottom: 2,
    },
    currencySymbolBadge: {
        width: 36,
        height: 36,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    currencyItemName: {
        fontSize: 13.5,
        fontWeight: '700',
        color: colors.text,
    },
    currencyItemSub: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 1,
    },
});
