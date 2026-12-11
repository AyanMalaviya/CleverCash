import React, { useState } from 'react';
import {
    Keyboard,
    Modal,
    Pressable,
    StyleProp,
    StyleSheet,
    Text,
    TouchableOpacity,
    useWindowDimensions,
    View,
    ViewStyle,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { NativeSwitch } from './ui';
import { useAppTheme } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';

export interface AffectBalanceToggleRowProps {
    mode: 'transaction' | 'transfer';
    value: boolean;
    onChange: (nextValue: boolean) => void;
    isEditingExistingAffected?: boolean;
    disabled?: boolean;
    containerStyle?: StyleProp<ViewStyle>;
    testID?: string;
}

/**
 * Compact, low-prominence toggle for controlling whether an entry affects account balance(s),
 * with a confirmation modal + explanatory note when turning it off.
 */
export function AffectBalanceToggleRow({
    mode,
    value,
    onChange,
    isEditingExistingAffected = false,
    disabled = false,
    containerStyle,
    testID = 'affect-balance-switch',
}: AffectBalanceToggleRowProps) {
    const { colors, isDark, themeMode } = useAppTheme();
    const { t } = useLanguage();
    const { width: windowWidth } = useWindowDimensions();
    const [isConfirmVisible, setIsConfirmVisible] = useState(false);

    const dialogWidth = Math.min(Math.max(windowWidth - 40, 260), 360);

    const labelText =
        mode === 'transfer' ? t('transfer.affectBalances') : t('addTransaction.affectBalance');

    const modalTitle =
        mode === 'transfer'
            ? t('transfer.affectBalancesOffConfirmTitle')
            : t('addTransaction.affectBalanceOffConfirmTitle');

    const modalBody =
        mode === 'transfer'
            ? isEditingExistingAffected
                ? t('transfer.affectBalancesOffConfirmEditBody')
                : t('transfer.affectBalancesOffConfirmBody')
            : isEditingExistingAffected
            ? t('addTransaction.affectBalanceOffConfirmEditBody')
            : t('addTransaction.affectBalanceOffConfirmBody');

    const modalNote =
        mode === 'transfer'
            ? isEditingExistingAffected
                ? t('transfer.affectBalancesOffEditNote')
                : t('transfer.affectBalancesOffNote')
            : isEditingExistingAffected
            ? t('addTransaction.affectBalanceOffEditNote')
            : t('addTransaction.affectBalanceOffNote');

    const handleSwitchChange = (nextVal: boolean) => {
        if (disabled) return;
        if (!nextVal && value) {
            Keyboard.dismiss();
            setIsConfirmVisible(true);
            return;
        }
        onChange(nextVal);
    };

    const handleCancelTurnOff = () => {
        setIsConfirmVisible(false);
    };

    const handleConfirmTurnOff = () => {
        setIsConfirmVisible(false);
        onChange(false);
    };

    return (
        <>
            <View
                style={[
                    styles.row,
                    {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.03)',
                    },
                    containerStyle,
                ]}
            >
                <View style={styles.labelGroup}>
                    <MaterialCommunityIcons
                        name="scale-balance"
                        size={13}
                        color={colors.textMuted}
                    />
                    <Text
                        style={[styles.label, { color: colors.textSecondary }]}
                        numberOfLines={2}
                    >
                        {labelText}
                    </Text>
                </View>

                <NativeSwitch
                    value={value}
                    onValueChange={handleSwitchChange}
                    color={colors.primary}
                    disabled={disabled}
                    compact
                    testID={testID}
                />
            </View>

            <Modal
                visible={isConfirmVisible}
                transparent
                animationType="fade"
                onRequestClose={handleCancelTurnOff}
            >
                <View style={styles.backdropContainer}>
                    <Pressable
                        style={[styles.backdrop, { backgroundColor: colors.modalBackdrop }]}
                        onPress={handleCancelTurnOff}
                    />
                    <View
                        style={[
                            styles.dialogCard,
                            {
                                width: dialogWidth,
                                backgroundColor: colors.surface,
                                borderColor:
                                    themeMode === 'MIDNIGHT'
                                        ? '#27272a'
                                        : isDark
                                        ? 'rgba(255, 255, 255, 0.12)'
                                        : '#e2e8f0',
                            },
                        ]}
                    >
                        <View
                            style={[
                                styles.iconCircle,
                                {
                                    backgroundColor: isDark
                                        ? 'rgba(245, 158, 11, 0.16)'
                                        : '#fef3c7',
                                },
                            ]}
                        >
                            <MaterialCommunityIcons
                                name="scale-balance"
                                size={24}
                                color={colors.warning}
                            />
                        </View>

                        <Text
                            testID="affect-balance-confirm-title"
                            style={[styles.titleText, { color: colors.text }]}
                        >
                            {modalTitle}
                        </Text>

                        <Text
                            testID="affect-balance-confirm-body"
                            style={[styles.messageText, { color: colors.textSecondary }]}
                        >
                            {modalBody}
                        </Text>

                        <View
                            testID="affect-balance-confirm-note"
                            style={[
                                styles.noteBox,
                                {
                                    backgroundColor: isDark
                                        ? 'rgba(245, 158, 11, 0.10)'
                                        : '#fffbeb',
                                    borderColor: isDark
                                        ? 'rgba(245, 158, 11, 0.28)'
                                        : '#fde68a',
                                },
                            ]}
                        >
                            <MaterialCommunityIcons
                                name="information-outline"
                                size={16}
                                color={colors.warning}
                                style={{ marginTop: 1 }}
                            />
                            <Text
                                style={[
                                    styles.noteText,
                                    { color: isDark ? '#fde68a' : '#92400e' },
                                ]}
                            >
                                {modalNote}
                            </Text>
                        </View>

                        <View style={styles.buttonRow}>
                            <TouchableOpacity
                                testID="affect-balance-keep-on-btn"
                                activeOpacity={0.75}
                                onPress={handleCancelTurnOff}
                                style={[
                                    styles.dialogButton,
                                    styles.cancelButton,
                                    {
                                        backgroundColor: colors.surfaceVariant,
                                        borderColor: colors.border,
                                    },
                                ]}
                            >
                                <Text
                                    style={[
                                        styles.buttonText,
                                        { color: colors.textSecondary, fontWeight: '600' },
                                    ]}
                                    numberOfLines={1}
                                >
                                    {t('addTransaction.affectBalanceKeepOn')}
                                </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                testID="affect-balance-turn-off-btn"
                                activeOpacity={0.8}
                                onPress={handleConfirmTurnOff}
                                style={[
                                    styles.dialogButton,
                                    { backgroundColor: colors.primary },
                                ]}
                            >
                                <Text
                                    style={[
                                        styles.buttonText,
                                        { color: colors.onPrimary, fontWeight: '700' },
                                    ]}
                                    numberOfLines={1}
                                >
                                    {t('addTransaction.affectBalanceTurnOff')}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>
        </>
    );
}

const styles = StyleSheet.create({
    row: {
        marginTop: 10,
        paddingVertical: 5,
        paddingHorizontal: 10,
        borderRadius: 10,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
    },
    labelGroup: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        flex: 1,
    },
    label: {
        fontSize: 12,
        fontWeight: '500',
        flexShrink: 1,
    },
    backdropContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    backdrop: {
        ...StyleSheet.absoluteFill,
    },
    dialogCard: {
        borderRadius: 22,
        borderWidth: 1,
        paddingTop: 22,
        paddingBottom: 18,
        paddingHorizontal: 20,
        alignItems: 'center',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.25,
        shadowRadius: 16,
        elevation: 10,
    },
    iconCircle: {
        width: 48,
        height: 48,
        borderRadius: 24,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 12,
    },
    titleText: {
        fontSize: 17,
        fontWeight: '800',
        textAlign: 'center',
        marginBottom: 8,
    },
    messageText: {
        fontSize: 13.5,
        lineHeight: 20,
        textAlign: 'center',
        paddingHorizontal: 4,
    },
    noteBox: {
        width: '100%',
        marginTop: 12,
        padding: 11,
        borderRadius: 12,
        borderWidth: 1,
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
    },
    noteText: {
        flex: 1,
        fontSize: 12,
        lineHeight: 17.5,
        fontWeight: '500',
    },
    buttonRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        width: '100%',
        marginTop: 18,
    },
    dialogButton: {
        flex: 1,
        borderRadius: 13,
        paddingVertical: 11,
        paddingHorizontal: 14,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cancelButton: {
        borderWidth: 1,
    },
    buttonText: {
        fontSize: 14,
    },
});

export default AffectBalanceToggleRow;
