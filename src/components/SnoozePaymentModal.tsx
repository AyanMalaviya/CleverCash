// src/components/SnoozePaymentModal.tsx
import React, { useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    Modal,
    Pressable,
    TouchableOpacity,
    Platform,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { NativeDateTimePicker } from './ui/NativeDateTimePicker';
import { useAppTheme } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';

export interface SnoozeTargetPayment {
    id: number;
    title: string;
    amount: number;
    dueDate: string;
    scheduleId?: number;
    accountId?: number;
    categoryId?: number | null;
    type?: 'INCOME' | 'EXPENSE';
}

interface SnoozePaymentModalProps {
    visible: boolean;
    onClose: () => void;
    target: SnoozeTargetPayment | null;
    onConfirmDelay: (newDate: Date) => Promise<void> | void;
    mode?: 'pending' | 'schedule';
}

export const SnoozePaymentModal: React.FC<SnoozePaymentModalProps> = ({
    visible,
    onClose,
    target,
    onConfirmDelay,
    mode = 'pending',
}) => {
    const { colors, isDark } = useAppTheme();
    const { formatAmount } = useCurrency();

    const [selectedDate, setSelectedDate] = useState<Date>(() => new Date(Date.now() + 60 * 60 * 1000));
    const [selectedOption, setSelectedOption] = useState<'1h' | '3h' | 'tomorrow' | '1w' | 'custom'>('1h');
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [showTimePicker, setShowTimePicker] = useState(false);
    const [isSaving, setIsSaving] = useState(false);

    if (!target) return null;

    const handleSelectOption = (option: '1h' | '3h' | 'tomorrow' | '1w' | 'custom') => {
        setSelectedOption(option);
        const now = new Date();

        if (option === '1h') {
            setSelectedDate(new Date(now.getTime() + 60 * 60 * 1000));
        } else if (option === '3h') {
            setSelectedDate(new Date(now.getTime() + 3 * 60 * 60 * 1000));
        } else if (option === 'tomorrow') {
            const tom = new Date(now);
            tom.setDate(tom.getDate() + 1);
            tom.setHours(9, 0, 0, 0);
            setSelectedDate(tom);
        } else if (option === '1w') {
            const nextWeek = new Date(now);
            nextWeek.setDate(nextWeek.getDate() + 7);
            setSelectedDate(nextWeek);
        } else if (option === 'custom') {
            setShowDatePicker(true);
        }
    };

    const handleConfirm = async () => {
        setIsSaving(true);
        try {
            await onConfirmDelay(selectedDate);
            onClose();
        } catch (error) {
            console.error('[SnoozePaymentModal] Error:', error);
        } finally {
            setIsSaving(false);
        }
    };

    const formattedTargetDueDate = target.dueDate
        ? new Date(target.dueDate).toLocaleString([], {
              dateStyle: 'medium',
              timeStyle: 'short',
          })
        : 'Not set';

    const formattedSelectedDate = selectedDate.toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'short',
    });

    return (
        <Modal
            visible={visible}
            transparent
            animationType="fade"
            onRequestClose={onClose}
        >
            <View style={styles.modalOverlay}>
                <Pressable style={styles.backdrop} onPress={onClose} />
                <View
                    style={[
                        styles.modalContainer,
                        {
                            backgroundColor: isDark ? colors.surface : '#ffffff',
                            borderColor: colors.border,
                        },
                    ]}
                >
                    {/* Header */}
                    <View style={styles.headerRow}>
                        <View style={styles.titleGroup}>
                            <View
                                style={[
                                    styles.iconBadge,
                                    { backgroundColor: isDark ? '#1e1b4b' : '#eff6ff' },
                                ]}
                            >
                                <MaterialCommunityIcons
                                    name="clock-time-four-outline"
                                    size={22}
                                    color={colors.primary}
                                />
                            </View>
                            <View>
                                <Text style={[styles.title, { color: colors.text }]}>
                                    {mode === 'pending' ? 'Delay Reminder' : 'Reschedule Payment'}
                                </Text>
                                <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                                    Choose when to be reminded next
                                </Text>
                            </View>
                        </View>
                        <TouchableOpacity
                            onPress={onClose}
                            style={[
                                styles.closeBtn,
                                { backgroundColor: isDark ? colors.surfaceElevated : '#f1f5f9' },
                            ]}
                        >
                            <MaterialCommunityIcons name="close" size={18} color={colors.textSecondary} />
                        </TouchableOpacity>
                    </View>

                    {/* Payment Summary Box */}
                    <View
                        style={[
                            styles.paymentBox,
                            {
                                backgroundColor: isDark ? colors.surfaceElevated : '#f8fafc',
                                borderColor: colors.border,
                            },
                        ]}
                    >
                        <View style={styles.paymentInfoRow}>
                            <Text style={[styles.paymentTitle, { color: colors.text }]} numberOfLines={1}>
                                {target.title}
                            </Text>
                            <Text
                                style={[
                                    styles.paymentAmount,
                                    { color: target.type === 'INCOME' ? '#22c55e' : colors.primary },
                                ]}
                            >
                                {formatAmount(target.amount)}
                            </Text>
                        </View>
                        <Text style={[styles.paymentDue, { color: colors.textSecondary }]}>
                            Currently due: {formattedTargetDueDate}
                        </Text>
                    </View>

                    {/* Snooze Presets */}
                    <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
                        QUICK SNOOZE PRESETS
                    </Text>

                    <View style={styles.presetGrid}>
                        <TouchableOpacity
                            activeOpacity={0.7}
                            style={[
                                styles.presetChip,
                                selectedOption === '1h' && {
                                    backgroundColor: colors.primary,
                                    borderColor: colors.primary,
                                },
                                { borderColor: isDark ? colors.border : '#e2e8f0' },
                            ]}
                            onPress={() => handleSelectOption('1h')}
                        >
                            <MaterialCommunityIcons
                                name="clock-outline"
                                size={16}
                                color={selectedOption === '1h' ? '#ffffff' : colors.text}
                            />
                            <Text
                                style={[
                                    styles.presetText,
                                    { color: selectedOption === '1h' ? '#ffffff' : colors.text },
                                ]}
                            >
                                +1 Hour
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            activeOpacity={0.7}
                            style={[
                                styles.presetChip,
                                selectedOption === '3h' && {
                                    backgroundColor: colors.primary,
                                    borderColor: colors.primary,
                                },
                                { borderColor: isDark ? colors.border : '#e2e8f0' },
                            ]}
                            onPress={() => handleSelectOption('3h')}
                        >
                            <MaterialCommunityIcons
                                name="clock-fast"
                                size={16}
                                color={selectedOption === '3h' ? '#ffffff' : colors.text}
                            />
                            <Text
                                style={[
                                    styles.presetText,
                                    { color: selectedOption === '3h' ? '#ffffff' : colors.text },
                                ]}
                            >
                                +3 Hours
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            activeOpacity={0.7}
                            style={[
                                styles.presetChip,
                                selectedOption === 'tomorrow' && {
                                    backgroundColor: colors.primary,
                                    borderColor: colors.primary,
                                },
                                { borderColor: isDark ? colors.border : '#e2e8f0' },
                            ]}
                            onPress={() => handleSelectOption('tomorrow')}
                        >
                            <MaterialCommunityIcons
                                name="weather-sunset-up"
                                size={16}
                                color={selectedOption === 'tomorrow' ? '#ffffff' : colors.text}
                            />
                            <Text
                                style={[
                                    styles.presetText,
                                    { color: selectedOption === 'tomorrow' ? '#ffffff' : colors.text },
                                ]}
                            >
                                Tomorrow 9AM
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            activeOpacity={0.7}
                            style={[
                                styles.presetChip,
                                selectedOption === (mode === 'schedule' ? '1w' : 'custom') && {
                                    backgroundColor: colors.primary,
                                    borderColor: colors.primary,
                                },
                                { borderColor: isDark ? colors.border : '#e2e8f0' },
                            ]}
                            onPress={() => {
                                if (mode === 'schedule') {
                                    handleSelectOption('1w');
                                } else {
                                    handleSelectOption('custom');
                                }
                            }}
                        >
                            <MaterialCommunityIcons
                                name={mode === 'schedule' ? 'calendar-week' : 'calendar-edit'}
                                size={16}
                                color={
                                    selectedOption === (mode === 'schedule' ? '1w' : 'custom')
                                        ? '#ffffff'
                                        : colors.text
                                }
                            />
                            <Text
                                style={[
                                    styles.presetText,
                                    {
                                        color:
                                            selectedOption === (mode === 'schedule' ? '1w' : 'custom')
                                                ? '#ffffff'
                                                : colors.text,
                                    },
                                ]}
                            >
                                {mode === 'schedule' ? '+1 Week' : 'Custom'}
                            </Text>
                        </TouchableOpacity>
                    </View>

                    {/* Custom Date & Time Picker Trigger */}
                    <TouchableOpacity
                        activeOpacity={0.75}
                        style={[
                            styles.customPickerBtn,
                            selectedOption === 'custom' && {
                                borderColor: colors.primary,
                                backgroundColor: isDark ? '#1e1b4b33' : '#eff6ff',
                            },
                            {
                                borderColor: colors.border,
                                backgroundColor: isDark ? colors.surfaceElevated : '#f8fafc',
                            },
                        ]}
                        onPress={() => {
                            setSelectedOption('custom');
                            setShowDatePicker(true);
                        }}
                    >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                            <MaterialCommunityIcons name="calendar-clock" size={20} color={colors.primary} />
                            <View>
                                <Text style={[styles.customPickerLabel, { color: colors.textSecondary }]}>
                                    New Reminder Due Date & Time
                                </Text>
                                <Text style={[styles.customPickerValue, { color: colors.text }]}>
                                    {formattedSelectedDate}
                                </Text>
                            </View>
                        </View>
                        <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textSecondary} />
                    </TouchableOpacity>

                    {/* Date Picker Modal */}
                    {showDatePicker && (
                        <NativeDateTimePicker
                            value={selectedDate}
                            mode="date"
                            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                            minimumDate={new Date(new Date().setHours(0, 0, 0, 0))}
                            onValueChange={(_event, date) => {
                                setShowDatePicker(false);
                                if (date) {
                                    const updated = new Date(selectedDate);
                                    updated.setFullYear(date.getFullYear(), date.getMonth(), date.getDate());
                                    setSelectedDate(updated);
                                    // Open time picker immediately after picking date
                                    setShowTimePicker(true);
                                }
                            }}
                            onDismiss={() => setShowDatePicker(false)}
                        />
                    )}

                    {/* Time Picker Modal */}
                    {showTimePicker && (
                        <NativeDateTimePicker
                            value={selectedDate}
                            mode="time"
                            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                            onValueChange={(_event, time) => {
                                setShowTimePicker(false);
                                if (time) {
                                    const updated = new Date(selectedDate);
                                    updated.setHours(time.getHours(), time.getMinutes(), 0, 0);
                                    setSelectedDate(updated);
                                }
                            }}
                            onDismiss={() => setShowTimePicker(false)}
                        />
                    )}

                    {/* Footer Actions */}
                    <View style={styles.footerRow}>
                        <TouchableOpacity
                            style={[
                                styles.cancelBtn,
                                {
                                    borderColor: colors.border,
                                    backgroundColor: isDark ? colors.surfaceElevated : '#f8fafc',
                                },
                            ]}
                            onPress={onClose}
                            disabled={isSaving}
                        >
                            <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>
                                Cancel
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[
                                styles.confirmBtn,
                                {
                                    backgroundColor: colors.primary,
                                },
                            ]}
                            onPress={handleConfirm}
                            disabled={isSaving}
                        >
                            <MaterialCommunityIcons name="check-circle-outline" size={18} color="#ffffff" />
                            <Text style={styles.confirmBtnText}>
                                {isSaving ? 'Delaying...' : 'Set Reminder'}
                            </Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    modalOverlay: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.55)',
        paddingHorizontal: 20,
    },
    backdrop: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
    },
    modalContainer: {
        width: '100%',
        maxWidth: 420,
        borderRadius: 22,
        padding: 20,
        borderWidth: 1,
        elevation: 8,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.25,
        shadowRadius: 10,
    },
    headerRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 16,
    },
    titleGroup: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    iconBadge: {
        width: 40,
        height: 40,
        borderRadius: 12,
        justifyContent: 'center',
        alignItems: 'center',
    },
    title: {
        fontSize: 17,
        fontWeight: '800',
    },
    subtitle: {
        fontSize: 12,
        marginTop: 1,
    },
    closeBtn: {
        width: 32,
        height: 32,
        borderRadius: 16,
        justifyContent: 'center',
        alignItems: 'center',
    },
    paymentBox: {
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        marginBottom: 16,
    },
    paymentInfoRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    paymentTitle: {
        fontSize: 15,
        fontWeight: '700',
        flex: 1,
        marginRight: 8,
    },
    paymentAmount: {
        fontSize: 17,
        fontWeight: '900',
    },
    paymentDue: {
        fontSize: 12,
        marginTop: 4,
    },
    sectionLabel: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.8,
        marginBottom: 10,
    },
    presetGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginBottom: 14,
    },
    presetChip: {
        flex: 1,
        minWidth: '45%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    presetText: {
        fontSize: 13,
        fontWeight: '700',
    },
    customPickerBtn: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        marginBottom: 18,
    },
    customPickerLabel: {
        fontSize: 11,
        fontWeight: '600',
    },
    customPickerValue: {
        fontSize: 14,
        fontWeight: '700',
        marginTop: 2,
    },
    footerRow: {
        flexDirection: 'row',
        gap: 10,
    },
    cancelBtn: {
        flex: 1,
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cancelBtnText: {
        fontSize: 14,
        fontWeight: '700',
    },
    confirmBtn: {
        flex: 2,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 12,
        borderRadius: 12,
    },
    confirmBtnText: {
        fontSize: 14,
        fontWeight: '800',
        color: '#ffffff',
    },
});
