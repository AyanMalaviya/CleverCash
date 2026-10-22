// src/components/LocalSplitGroupsList.tsx
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
    View, StyleSheet, ScrollView, TouchableOpacity, Alert,
    Modal, TextInput, Platform, ToastAndroid,
} from 'react-native';
import { Text, FAB, Button, IconButton, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import {
    LocalSplitGroup,
    getLocalGroups,
    createLocalGroup,
} from '../services/LocalSplitService';
import { LocalSplitGroupDetailView } from './LocalSplitGroupDetailView';
import { getUserUpiId } from '../services/AuthService';

const POPULAR_EMOJIS = ['🏖️', '🍕', '🏠', '🚗', '✈️', '💼', '🍻', '☕', '🎬', '🧗', '🎉', '⚽', '🍔', '🎁', '🛒', '👥'];

interface LocalSplitGroupsListProps {
    userUpiId?: string | null;
}

export const LocalSplitGroupsList: React.FC<LocalSplitGroupsListProps> = ({ userUpiId }) => {
    const { colors, isDark } = useAppTheme();
    const { formatAmount } = useCurrency();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [loading, setLoading] = useState(true);
    const [groups, setGroups] = useState<LocalSplitGroup[]>([]);
    const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);

    // Create Group Modal
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [groupName, setGroupName] = useState('');
    const [selectedEmoji, setSelectedEmoji] = useState('🏖️');
    const [yourName, setYourName] = useState('You');
    const [upiIdInput, setUpiIdInput] = useState('');
    const [friendInput, setFriendInput] = useState('');
    const [friendsList, setFriendsList] = useState<string[]>([]);

    const loadGroups = useCallback(async () => {
        try {
            const data = await getLocalGroups();
            setGroups(data);
        } catch (e) {
            console.warn('Failed to load local split groups:', e);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        let isMounted = true;
        (async () => {
            if (!isMounted) return;
            await loadGroups();
            const saved = await getUserUpiId();
            if (!isMounted) return;
            if (saved) setUpiIdInput(saved);
            else if (userUpiId) setUpiIdInput(userUpiId);
        })();
        return () => {
            isMounted = false;
        };
    }, [loadGroups, userUpiId]);

    // Summary calculations across all local groups
    const summary = useMemo(() => {
        let totalReceivable = 0;
        let totalPayable = 0;
        for (const g of groups) {
            const net = g.your_net_balance || 0;
            if (net > 0) totalReceivable += net;
            else if (net < 0) totalPayable += Math.abs(net);
        }
        return { totalReceivable, totalPayable };
    }, [groups]);

    const handleAddFriendChip = () => {
        const trimmed = friendInput.trim();
        if (!trimmed) return;
        if (friendsList.some(f => f.toLowerCase() === trimmed.toLowerCase())) {
            Alert.alert('Already Added', `"${trimmed}" is already in the list.`);
            return;
        }
        setFriendsList([...friendsList, trimmed]);
        setFriendInput('');
    };

    const handleRemoveFriendChip = (index: number) => {
        setFriendsList(friendsList.filter((_, i) => i !== index));
    };

    const handleCreateGroup = async () => {
        if (!groupName.trim()) {
            Alert.alert('Required', 'Please enter a name for your group/trip.');
            return;
        }

        try {
            const newId = await createLocalGroup(
                groupName.trim(),
                selectedEmoji,
                'INR',
                friendsList,
                yourName.trim() || 'You',
                upiIdInput.trim() || undefined
            );

            setGroupName('');
            setFriendsList([]);
            setFriendInput('');
            setShowCreateModal(false);
            if (Platform.OS === 'android') ToastAndroid.show('Group created! 🎉', ToastAndroid.SHORT);

            await loadGroups();
            setSelectedGroupId(newId);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to create group.');
        }
    };

    // If a group is currently opened, display its full detail view
    if (selectedGroupId) {
        return (
            <LocalSplitGroupDetailView
                groupId={selectedGroupId}
                onBack={() => {
                    setSelectedGroupId(null);
                    loadGroups();
                }}
                userUpiId={upiIdInput || userUpiId}
            />
        );
    }

    return (
        <View style={styles.container}>
            {/* Header Banner */}
            <View style={styles.header}>
                <View style={styles.headerPill}>
                    <MaterialCommunityIcons name="shield-check" size={14} color="#10b981" />
                    <Text style={styles.headerPillText}>100% OFFLINE & LOCAL</Text>
                </View>
                <Text style={styles.headerTitle}>CleverSplit • Manage for All</Text>
                <Text style={styles.headerSubtitle}>
                    {"Manage group trips, flatmates & shared bills entirely on your phone. Your friends don't need to download any app!"}
                </Text>
            </View>

            {/* Overall Balance Summary Bar */}
            {groups.length > 0 ? (
                <View style={styles.overviewBar}>
                    <View style={styles.overviewCard}>
                        <Text style={styles.overviewLabel}>YOU ARE OWED</Text>
                        <Text style={[styles.overviewValue, { color: '#10b981' }]}>
                            +{formatAmount(summary.totalReceivable)}
                        </Text>
                    </View>
                    <View style={styles.overviewDivider} />
                    <View style={styles.overviewCard}>
                        <Text style={styles.overviewLabel}>YOU OWE</Text>
                        <Text style={[styles.overviewValue, { color: summary.totalPayable > 0 ? '#ef4444' : colors.textSecondary }]}>
                            {summary.totalPayable > 0 ? `-${formatAmount(summary.totalPayable)}` : formatAmount(0)}
                        </Text>
                    </View>
                </View>
            ) : null}

            {/* Groups List */}
            {loading ? (
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                    <ActivityIndicator size="large" color={colors.primary} />
                </View>
            ) : groups.length === 0 ? (
                <View style={styles.emptyContainer}>
                    <View style={styles.emptyIconCircle}>
                        <MaterialCommunityIcons name="account-group" size={48} color={colors.primary} />
                    </View>
                    <Text style={styles.emptyTitle}>No Local Groups Yet</Text>
                    <Text style={styles.emptySubtitle}>
                        {"Start a group for a trip, house rent, or dinner party. Add your friends' names and track who paid what with zero setup for them."}
                    </Text>
                    <Button
                        mode="contained"
                        icon="plus"
                        onPress={() => setShowCreateModal(true)}
                        style={styles.createBtn}
                    >
                        Create Your First Group
                    </Button>
                </View>
            ) : (
                <ScrollView contentContainerStyle={styles.scrollList} showsVerticalScrollIndicator={false}>
                    <Text style={styles.listSectionTitle}>ACTIVE GROUPS ({groups.length})</Text>
                    {groups.map(g => {
                        const net = g.your_net_balance || 0;
                        return (
                            <TouchableOpacity
                                key={g.id}
                                activeOpacity={0.8}
                                onPress={() => setSelectedGroupId(g.id)}
                                style={styles.groupCard}
                            >
                                <View style={styles.groupEmojiCircle}>
                                    <Text style={{ fontSize: 28 }}>{g.emoji || '👥'}</Text>
                                </View>
                                <View style={{ flex: 1, marginLeft: 12 }}>
                                    <Text style={styles.groupCardTitle}>{g.name}</Text>
                                    <Text style={styles.groupCardSubtitle}>
                                        {g.member_count} members • Total: {formatAmount(g.total_spent || 0)}
                                    </Text>
                                </View>
                                <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
                                    {net > 0.01 ? (
                                        <View style={[styles.statusBadge, { backgroundColor: isDark ? '#132e22' : '#ecfdf5' }]}>
                                            <Text style={[styles.statusBadgeText, { color: '#10b981' }]}>
                                                +{formatAmount(net)}
                                            </Text>
                                        </View>
                                    ) : net < -0.01 ? (
                                        <View style={[styles.statusBadge, { backgroundColor: isDark ? '#3b1c1c' : '#fef2f2' }]}>
                                            <Text style={[styles.statusBadgeText, { color: '#ef4444' }]}>
                                                -{formatAmount(Math.abs(net))}
                                            </Text>
                                        </View>
                                    ) : (
                                        <View style={[styles.statusBadge, { backgroundColor: isDark ? '#272732' : '#f1f5f9' }]}>
                                            <Text style={[styles.statusBadgeText, { color: colors.textSecondary }]}>
                                                Settled
                                            </Text>
                                        </View>
                                    )}
                                    <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textSecondary} style={{ marginTop: 4 }} />
                                </View>
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>
            )}

            {/* FAB */}
            {groups.length > 0 ? (
                <FAB
                    icon="plus"
                    label="New Group"
                    style={[styles.fab, { backgroundColor: colors.primary }]}
                    color="#ffffff"
                    onPress={() => setShowCreateModal(true)}
                />
            ) : null}

            {/* ─── CREATE GROUP MODAL ───────────────────────────────── */}
            <Modal
                visible={showCreateModal}
                transparent
                animationType="slide"
                onRequestClose={() => setShowCreateModal(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>New Split Group / Trip</Text>
                            <IconButton icon="close" size={20} onPress={() => setShowCreateModal(false)} />
                        </View>

                        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
                            {/* Group Name & Emoji Picker */}
                            <Text style={styles.inputLabel}>GROUP / EVENT NAME</Text>
                            <TextInput
                                style={[styles.textInput, { color: colors.text, borderColor: colors.border }]}
                                placeholder="e.g. Goa Vacation, Flat 302, Friday Dinner"
                                placeholderTextColor={colors.textSecondary}
                                value={groupName}
                                onChangeText={setGroupName}
                            />

                            <Text style={styles.inputLabel}>CHOOSE AN ICON</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
                                <View style={{ flexDirection: 'row', gap: 8 }}>
                                    {POPULAR_EMOJIS.map(emoji => (
                                        <TouchableOpacity
                                            key={emoji}
                                            onPress={() => setSelectedEmoji(emoji)}
                                            style={[
                                                styles.emojiPill,
                                                selectedEmoji === emoji && { borderColor: colors.primary, backgroundColor: isDark ? '#272732' : '#ede9fe' },
                                            ]}
                                        >
                                            <Text style={{ fontSize: 22 }}>{emoji}</Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            </ScrollView>

                            {/* User details */}
                            <Text style={styles.inputLabel}>YOUR DISPLAY NAME</Text>
                            <TextInput
                                style={[styles.textInput, { color: colors.text, borderColor: colors.border }]}
                                placeholder="You"
                                placeholderTextColor={colors.textSecondary}
                                value={yourName}
                                onChangeText={setYourName}
                            />

                            <Text style={styles.inputLabel}>YOUR UPI ID (FOR FRIENDS TO PAY YOU)</Text>
                            <TextInput
                                style={[styles.textInput, { color: colors.text, borderColor: colors.border }]}
                                placeholder="e.g. yourname@okhdfcbank"
                                placeholderTextColor={colors.textSecondary}
                                value={upiIdInput}
                                onChangeText={setUpiIdInput}
                                autoCapitalize="none"
                            />

                            {/* Add Friends Section */}
                            <Text style={styles.inputLabel}>ADD FRIENDS (NO APP NEEDED FOR THEM)</Text>
                            <View style={styles.friendInputRow}>
                                <TextInput
                                    style={[styles.friendTextInput, { color: colors.text, borderColor: colors.border }]}
                                    placeholder="Type friend's name (e.g. Rahul)"
                                    placeholderTextColor={colors.textSecondary}
                                    value={friendInput}
                                    onChangeText={setFriendInput}
                                    onSubmitEditing={handleAddFriendChip}
                                    returnKeyType="done"
                                />
                                <TouchableOpacity
                                    activeOpacity={0.8}
                                    onPress={handleAddFriendChip}
                                    style={[styles.addFriendBtn, { backgroundColor: colors.primary }]}
                                >
                                    <MaterialCommunityIcons name="plus" size={20} color="#ffffff" />
                                </TouchableOpacity>
                            </View>

                            {/* Friend Chips */}
                            <View style={styles.chipsWrap}>
                                <View style={styles.chipPermanent}>
                                    <Text style={styles.chipTextPermanent}>{yourName || 'You'} (Organizer)</Text>
                                </View>
                                {friendsList.map((friend, idx) => (
                                    <View key={idx} style={styles.friendChip}>
                                        <Text style={styles.friendChipText}>{friend}</Text>
                                        <TouchableOpacity onPress={() => handleRemoveFriendChip(idx)}>
                                            <MaterialCommunityIcons name="close-circle" size={16} color={colors.textSecondary} />
                                        </TouchableOpacity>
                                    </View>
                                ))}
                            </View>

                            <Button
                                mode="contained"
                                onPress={handleCreateGroup}
                                style={{ backgroundColor: colors.primary, borderRadius: 14, marginTop: 20 }}
                            >
                                Create Group
                            </Button>
                        </ScrollView>
                    </View>
                </View>
            </Modal>
        </View>
    );
};

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    header: {
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 8,
    },
    headerPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        alignSelf: 'flex-start',
        backgroundColor: isDark ? '#132e22' : '#ecfdf5',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
        marginBottom: 6,
    },
    headerPillText: {
        fontSize: 10,
        fontWeight: '900',
        color: '#10b981',
        letterSpacing: 0.8,
    },
    headerTitle: {
        fontSize: 22,
        fontWeight: '900',
        color: colors.text,
    },
    headerSubtitle: {
        fontSize: 12,
        color: colors.textSecondary,
        marginTop: 4,
        lineHeight: 17,
    },
    overviewBar: {
        flexDirection: 'row',
        marginHorizontal: 16,
        marginTop: 10,
        marginBottom: 10,
        backgroundColor: colors.card,
        borderRadius: 16,
        padding: 14,
        borderWidth: isDark ? 1 : 0,
        borderColor: colors.border,
        elevation: 1,
    },
    overviewCard: {
        flex: 1,
        alignItems: 'center',
    },
    overviewLabel: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.8,
        color: colors.textSecondary,
        marginBottom: 2,
    },
    overviewValue: {
        fontSize: 18,
        fontWeight: '900',
    },
    overviewDivider: {
        width: 1,
        backgroundColor: colors.border,
        marginVertical: 4,
    },
    scrollList: {
        paddingHorizontal: 16,
        paddingTop: 6,
        paddingBottom: 90,
    },
    listSectionTitle: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.8,
        color: colors.textSecondary,
        marginBottom: 10,
    },
    groupCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.card,
        borderRadius: 18,
        padding: 14,
        marginBottom: 10,
        borderWidth: isDark ? 1 : 0,
        borderColor: colors.border,
        elevation: 1,
    },
    groupEmojiCircle: {
        width: 48,
        height: 48,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: isDark ? '#272732' : '#f1f5f9',
    },
    groupCardTitle: {
        fontSize: 15,
        fontWeight: '800',
        color: colors.text,
    },
    groupCardSubtitle: {
        fontSize: 12,
        color: colors.textSecondary,
        marginTop: 2,
    },
    statusBadge: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 10,
    },
    statusBadgeText: {
        fontSize: 12,
        fontWeight: '800',
    },
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 28,
        paddingBottom: 40,
    },
    emptyIconCircle: {
        width: 80,
        height: 80,
        borderRadius: 40,
        backgroundColor: isDark ? colors.surfaceVariant : '#ede9fe',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    emptyTitle: {
        fontSize: 20,
        fontWeight: '900',
        color: colors.text,
        marginBottom: 6,
    },
    emptySubtitle: {
        fontSize: 13,
        color: colors.textSecondary,
        textAlign: 'center',
        lineHeight: 19,
        marginBottom: 20,
    },
    createBtn: {
        backgroundColor: colors.primary,
        borderRadius: 14,
        paddingHorizontal: 12,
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
    emojiPill: {
        width: 44,
        height: 44,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: 'center',
        justifyContent: 'center',
    },
    friendInputRow: {
        flexDirection: 'row',
        gap: 8,
        marginBottom: 10,
    },
    friendTextInput: {
        flex: 1,
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 10,
        fontSize: 14,
    },
    addFriendBtn: {
        width: 44,
        height: 44,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    chipsWrap: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginTop: 4,
    },
    chipPermanent: {
        backgroundColor: isDark ? '#2d2d3d' : '#ede9fe',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 10,
    },
    chipTextPermanent: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.primary,
    },
    friendChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: isDark ? '#272732' : '#f1f5f9',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 10,
    },
    friendChipText: {
        fontSize: 12,
        fontWeight: '600',
        color: colors.text,
    },
});
