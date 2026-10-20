// src/screens/ManageSchedulesScreen.tsx
import React, { useState, useCallback, useMemo } from 'react';
import { View, StyleSheet, Alert, ScrollView } from 'react-native';
import { List, Card, Text, FAB, IconButton, Divider, ActivityIndicator } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { getScheduledPayments, deleteScheduledPayment } from '../database/services';
import { ScheduledPayment } from '../types/database';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';

export default function ManageSchedulesScreen({ navigation }: any) {
    const { colors, isDark } = useAppTheme();
    const { formatAmount } = useCurrency();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [scheduledItems, setScheduledItems] = useState<ScheduledPayment[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isProcessing, setIsProcessing] = useState(false);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const loadData = async () => {
                try {
                    const data = await getScheduledPayments();
                    if (isActive) setScheduledItems(data);
                } finally {
                    if (isActive) setIsLoading(false);
                }
            };
            loadData();
            return () => { isActive = false; };
        }, [])
    );

    const refreshData = useCallback(async () => {
        const data = await getScheduledPayments();
        setScheduledItems(data);
    }, []);

    const handleDelete = useCallback((id: number) => {
        Alert.alert("Delete Schedule", "Are you sure? This will permanently stop this scheduled payment.", [
            { text: "Cancel", style: "cancel" },
            { 
                text: "Delete", 
                style: "destructive", 
                onPress: async () => {
                    setIsProcessing(true);
                    try {
                        await deleteScheduledPayment(id);
                        await refreshData();
                    } catch (error: any) {
                        Alert.alert('Error', error.message || 'Failed to delete schedule.');
                    } finally {
                        setIsProcessing(false);
                    }
                }
            }
        ]);
    }, [refreshData]);

    const handleEdit = useCallback((item: ScheduledPayment) => {
        navigation.navigate('AddSchedule', { scheduleToEdit: item });
    }, [navigation]);

    if (isLoading) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <ActivityIndicator size="large" color={colors.primary} />
            </View>
        );
    }

    return (
        <View style={styles.container}>
            <ScrollView 
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 80 }}
            >
                <Card style={styles.card}>
                    {scheduledItems.length === 0 ? (
                        <Card.Content>
                            <Text variant="bodyMedium" style={styles.noDataText}>
                                {t('schedules.noSchedules')}
                            </Text>
                        </Card.Content>
                    ) : (
                        scheduledItems.map((item, index) => (
                            <View key={item.id}>
                                <List.Item
                                    title={item.title}
                                    titleStyle={{ color: colors.text }}
                                    description={item.is_active === 0 
                                        ? `${t('schedules.completed')} (${item.frequency})` 
                                        : `${t('schedules.nextDue')}: ${new Date(item.next_due_date).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} (${item.frequency})`}
                                    descriptionStyle={{ color: colors.textSecondary }}
                                    left={props => (
                                        <List.Icon 
                                            {...props} 
                                            icon={item.type === 'INCOME' ? "cash-plus" : "cash-minus"} 
                                            color={item.is_active === 0 ? colors.textMuted : (item.type === 'INCOME' ? colors.success : colors.error)} 
                                        />
                                    )}
                                    right={() => (
                                        <View style={styles.rightAction}>
                                            <Text style={[styles.amount, { color: item.is_active === 0 ? colors.textMuted : (item.type === 'EXPENSE' ? colors.error : colors.success) }]}>
                                                {formatAmount(item.amount)}
                                            </Text>
                                            
                                            <IconButton 
                                                icon="pencil-outline" 
                                                iconColor={colors.primary} 
                                                size={20} 
                                                onPress={() => handleEdit(item)} 
                                                disabled={isProcessing} 
                                            />
                                            
                                            <IconButton 
                                                icon="trash-can-outline" 
                                                iconColor={colors.error} 
                                                size={20} 
                                                onPress={() => handleDelete(item.id)} 
                                                disabled={isProcessing} 
                                            />
                                        </View>
                                    )}
                                />
                                {index < scheduledItems.length - 1 && <Divider style={{ backgroundColor: colors.divider }} />}
                            </View>
                        ))
                    )}
                </Card>
            </ScrollView>

            <FAB
                icon="plus"
                color={colors.onPrimary}
                style={[styles.fab, { bottom: Math.max(insets.bottom, 16) }]}
                onPress={() => navigation.navigate('AddSchedule')}
                label={t('schedules.addNew')}
            />
        </View>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    card: { margin: 16, backgroundColor: colors.card, borderWidth: isDark ? 1 : 0, borderColor: colors.cardBorder, borderRadius: 16 },
    noDataText: { color: colors.textMuted, fontStyle: 'italic', textAlign: 'center', marginVertical: 20 },
    rightAction: { flexDirection: 'row', alignItems: 'center' },
    amount: { fontWeight: 'bold', fontSize: 16, marginRight: 8 },
    fab: { position: 'absolute', margin: 16, right: 0, bottom: 0, backgroundColor: colors.primary } 
});