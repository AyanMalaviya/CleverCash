// src/components/UpiQrDisplayModal.tsx
import React, { useState } from 'react';
import {
    View, StyleSheet, ScrollView, Modal, TouchableOpacity, Share,
    ToastAndroid, Platform, StatusBar, TextInput, Linking,
    Alert, useWindowDimensions,
} from 'react-native';
import { KeyboardModalContainer } from './ui';
import { Text, IconButton, Button } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import * as Clipboard from 'expo-clipboard';
import { useAppTheme } from '../context/ThemeContext';
import { buildUpiQrString } from '../services/LocalSplitService';
import { buildUpiLaunchPayload, executeUpiPayment, handleUpiFailureRecovery } from '../services/UpiService';
import { UpiLogo } from './UpiLogo';

export interface UpiQrDisplayModalProps {
    visible: boolean;
    onClose: () => void;
    upiId: string;
    amount: number;
    payeeName: string;
    groupName?: string;
    currencySymbol?: string;
    onSaveUpiId?: (newUpiId: string) => Promise<void> | void;
    onOpenProfile?: () => void;
}

export const UpiQrDisplayModal: React.FC<UpiQrDisplayModalProps> = ({
    visible,
    onClose,
    upiId,
    amount,
    payeeName,
    groupName,
    currencySymbol = '₹',
    onSaveUpiId,
    onOpenProfile,
}) => {
    const { colors, isDark } = useAppTheme();
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const qrSize = Math.min(200, Math.max(132, Math.floor(Math.min(windowWidth - 120, windowHeight * 0.34))));
    const [copied, setCopied] = useState(false);
    const [prevProps, setPrevProps] = useState({ amount, visible, upiId });
    const [isEditingAmount, setIsEditingAmount] = useState(false);
    const [currentAmountStr, setCurrentAmountStr] = useState<string>(amount > 0 ? amount.toFixed(2) : '');
    const [customUpiId, setCustomUpiId] = useState<string>(upiId || '');
    const [isEditingUpi, setIsEditingUpi] = useState(false);
    const [isSavingUpi, setIsSavingUpi] = useState(false);

    if (prevProps.amount !== amount || prevProps.visible !== visible || prevProps.upiId !== upiId) {
        setPrevProps({ amount, visible, upiId });
        setCurrentAmountStr(amount > 0 ? amount.toFixed(2) : '');
        setIsEditingAmount(false);
        setCustomUpiId(upiId || '');
        setIsEditingUpi(!upiId);
    }

    const effectiveUpi = (customUpiId || '').trim();
    const parsedAmount = parseFloat(currentAmountStr) || 0;

    const qrValue = effectiveUpi ? buildUpiQrString(
        effectiveUpi,
        parsedAmount,
        payeeName || 'CleverSplit',
        groupName ? `${groupName} Settlement` : 'CleverSplit Settlement'
    ) : '';

    const handleCopyUpi = async () => {
        if (!effectiveUpi) return;
        try {
            await Clipboard.setStringAsync(effectiveUpi);
            setCopied(true);
            if (Platform.OS === 'android') {
                ToastAndroid.show('UPI ID copied to clipboard', ToastAndroid.SHORT);
            }
            setTimeout(() => setCopied(false), 2000);
        } catch (e) {
            console.warn('Copy error:', e);
        }
    };

    const handleShareLink = async () => {
        if (!effectiveUpi) {
            Alert.alert('UPI ID Required', 'Please enter a UPI ID first to share payment links.');
            return;
        }
        try {
            const safeLink = buildUpiLaunchPayload(
                effectiveUpi,
                payeeName || 'CleverSplit',
                parsedAmount,
                groupName ? `${groupName} Settlement` : 'CleverSplit Settlement'
            ).url;
            const amtText = parsedAmount > 0 ? ` ${currencySymbol}${parsedAmount.toFixed(2)}` : '';
            await Share.share({
                title: 'Pay via UPI',
                message: `Pay${amtText} to ${payeeName} via UPI:\nUPI ID: ${effectiveUpi}\n\nPayment Link:\n${safeLink}`,
            });
        } catch (e) {
            console.warn('Share error:', e);
        }
    };

    const handleShareWhatsApp = async () => {
        if (!effectiveUpi) {
            Alert.alert('UPI ID Required', 'Please enter a UPI ID first to share payment links.');
            return;
        }
        try {
            const safeLink = buildUpiLaunchPayload(
                effectiveUpi,
                payeeName || 'CleverSplit',
                parsedAmount,
                groupName ? `${groupName} Settlement` : 'CleverSplit Settlement'
            ).url;
            const amtText = parsedAmount > 0 ? ` *${currencySymbol}${parsedAmount.toFixed(2)}*` : '';
            const message = `*Payment Request from ${payeeName}* 💳\nPlease transfer${amtText} for *${groupName || 'Settlement'}* via UPI:\n\n*UPI ID:* \`${effectiveUpi}\`\n\n*1-Tap Pay Link:* ${safeLink}\n\n_Generated via CleverCash_`;
            const waUrl = `whatsapp://send?text=${encodeURIComponent(message)}`;
            const canOpen = await Linking.canOpenURL(waUrl).catch(() => false);
            if (canOpen) {
                await Linking.openURL(waUrl);
            } else {
                await Linking.openURL(`https://wa.me/?text=${encodeURIComponent(message)}`);
            }
        } catch (e) {
            console.warn('WhatsApp share error:', e);
            handleShareLink();
        }
    };

    const handleOpenInUpiApp = async () => {
        if (!effectiveUpi) {
            Alert.alert('UPI ID Required', 'Please enter a UPI ID first to launch UPI apps.');
            return;
        }
        const note = groupName ? `${groupName} Settlement` : 'CleverSplit Settlement';
        try {
            const res = await executeUpiPayment({
                upiId: effectiveUpi,
                name: payeeName || 'CleverSplit',
                amount: parsedAmount,
                note,
            });
            if (!res.launched) {
                Alert.alert('Cannot Open UPI', 'No compatible UPI payment app found on this device.');
            } else if (res.status === 'FAILURE') {
                await handleUpiFailureRecovery({
                    upiId: effectiveUpi,
                    payeeName: payeeName || 'CleverSplit',
                    amount: parsedAmount,
                    note,
                    alreadyOmittedAmount: Boolean(res.omittedUnsignedAmount),
                });
            } else if (res.omittedUnsignedAmount && parsedAmount > 0 && Platform.OS === 'android') {
                ToastAndroid.show(
                    `Recipient ready — enter ₹${parsedAmount.toFixed(2)} in UPI app (safe P2P mode).`,
                    ToastAndroid.LONG
                );
            }
        } catch (e) {
            console.warn('UPI app launch error:', e);
        }
    };

    const handleSaveUpi = async () => {
        if (!effectiveUpi || !onSaveUpiId) {
            setIsEditingUpi(false);
            return;
        }
        try {
            setIsSavingUpi(true);
            await onSaveUpiId(effectiveUpi);
            setIsEditingUpi(false);
            if (Platform.OS === 'android') {
                ToastAndroid.show('UPI ID saved to profile! ✅', ToastAndroid.SHORT);
            }
        } catch (e) {
            console.warn('Failed to save UPI ID:', e);
        } finally {
            setIsSavingUpi(false);
        }
    };

    return (
        <Modal
            visible={visible}
            transparent
            animationType="fade"
            onRequestClose={onClose}
        >
            <View style={styles.overlay}>
                <StatusBar backgroundColor="rgba(0,0,0,0.8)" barStyle="light-content" />
                <KeyboardModalContainer
                    active={visible}
                    style={{ width: '100%', alignItems: 'center', justifyContent: 'center' }}
                >
                    <View
                        style={[
                            styles.modalCard,
                            {
                                backgroundColor: isDark ? '#1e1e24' : '#ffffff',
                                maxHeight: Math.min(windowHeight * 0.9, 760),
                            },
                        ]}
                    >
                        <ScrollView
                            contentContainerStyle={{ alignItems: 'center', width: '100%', paddingBottom: 16 }}
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                        >
                            {/* Header */}
                            <View style={styles.header}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                    <UpiLogo size={24} />
                                    <Text style={[styles.title, { color: isDark ? '#ffffff' : '#0f172a' }]}>
                                        Scan & Pay via UPI
                                    </Text>
                                </View>
                                <IconButton
                                    icon="close"
                                    size={22}
                                    iconColor={colors.textSecondary}
                                    onPress={onClose}
                                />
                            </View>

                            {/* Amount Banner with Inline Edit */}
                            <View style={[styles.amountBanner, { backgroundColor: isDark ? '#132e22' : '#ecfdf5' }]}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', paddingHorizontal: 4 }}>
                                    <Text style={[styles.amountLabel, { color: isDark ? '#34d399' : '#059669' }]}>
                                        SETTLEMENT AMOUNT
                                    </Text>
                                    <TouchableOpacity
                                        onPress={() => setIsEditingAmount(!isEditingAmount)}
                                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                    >
                                        <MaterialCommunityIcons
                                            name={isEditingAmount ? 'check' : 'pencil-outline'}
                                            size={13}
                                            color={isDark ? '#34d399' : '#059669'}
                                        />
                                        <Text style={{ fontSize: 11, fontWeight: '700', color: isDark ? '#34d399' : '#059669' }}>
                                            {isEditingAmount ? 'Done' : 'Edit'}
                                        </Text>
                                    </TouchableOpacity>
                                </View>

                                {isEditingAmount ? (
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
                                        <Text style={{ fontSize: 24, fontWeight: '900', color: isDark ? '#34d399' : '#059669' }}>
                                            {currencySymbol}
                                        </Text>
                                        <TextInput
                                            key={`qr-amt-${isEditingAmount}`}
                                            style={[
                                                styles.amountInput,
                                                {
                                                    color: isDark ? '#34d399' : '#059669',
                                                    backgroundColor: isDark ? '#064e3b' : '#d1fae5',
                                                    borderColor: isDark ? '#10b981' : '#059669',
                                                }
                                            ]}
                                            defaultValue={currentAmountStr}
                                            onChangeText={setCurrentAmountStr}
                                            keyboardType="numeric"
                                            autoCorrect={false}
                                            spellCheck={false}
                                            autoFocus
                                            placeholder="0.00"
                                            placeholderTextColor={isDark ? '#6ee7b7' : '#047857'}
                                        />
                                    </View>
                                ) : (
                                    <Text style={[styles.amountValue, { color: isDark ? '#34d399' : '#059669' }]}>
                                        {currencySymbol}{parsedAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </Text>
                                )}

                                {groupName ? (
                                    <Text style={{ fontSize: 12, color: isDark ? '#a7f3d0' : '#065f46', marginTop: 2 }}>
                                        For {groupName}
                                    </Text>
                                ) : null}
                            </View>

                            {/* QR Code OR Missing UPI Card */}
                            {effectiveUpi ? (
                                <View style={styles.qrContainer}>
                                    <QRCode
                                        value={qrValue}
                                        size={qrSize}
                                        color="#000000"
                                        backgroundColor="#ffffff"
                                    />
                                </View>
                            ) : (
                                <View style={[styles.missingUpiCard, { backgroundColor: isDark ? '#272732' : '#f8fafc', borderColor: isDark ? '#3b3b4f' : '#e2e8f0' }]}>
                                    <MaterialCommunityIcons name="qrcode-scan" size={36} color={colors.primary} />
                                    <Text style={[styles.missingUpiTitle, { color: colors.text }]}>
                                        Enter UPI ID to Generate QR
                                    </Text>
                                    <Text style={[styles.missingUpiSubtitle, { color: colors.textSecondary }]}>
                                        Enter {payeeName ? `${payeeName}'s` : 'your'} UPI ID to generate the QR code instantly:
                                    </Text>

                                    <View style={styles.upiInputRow}>
                                        <TextInput
                                            style={[
                                                styles.upiInput,
                                                {
                                                    backgroundColor: isDark ? '#1a1a24' : '#ffffff',
                                                    color: colors.text,
                                                    borderColor: isDark ? '#3b3b4f' : '#cbd5e1',
                                                }
                                            ]}
                                            placeholder="e.g. name@okhdfcbank"
                                            placeholderTextColor={colors.textSecondary}
                                            defaultValue={customUpiId}
                                            onChangeText={setCustomUpiId}
                                            autoCapitalize="none"
                                            autoCorrect={false}
                                            spellCheck={false}
                                            keyboardType="email-address"
                                        />
                                        {onSaveUpiId && effectiveUpi ? (
                                            <TouchableOpacity
                                                onPress={handleSaveUpi}
                                                style={[styles.saveUpiBtn, { backgroundColor: colors.primary }]}
                                                disabled={isSavingUpi}
                                            >
                                                <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 12 }}>
                                                    {isSavingUpi ? '...' : 'Save'}
                                                </Text>
                                            </TouchableOpacity>
                                        ) : null}
                                    </View>

                                    <View style={[styles.tipBox, { backgroundColor: isDark ? '#222230' : '#f1f5f9' }]}>
                                        <MaterialCommunityIcons name="lightbulb-outline" size={14} color="#f59e0b" />
                                        <Text style={[styles.tipText, { color: colors.textSecondary }]}>
                                            Tip: Set your UPI ID once in your Group Profile to auto-generate your QR anytime.
                                        </Text>
                                        {onOpenProfile ? (
                                            <TouchableOpacity onPress={() => { onClose(); onOpenProfile(); }}>
                                                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.primary, textDecorationLine: 'underline', marginTop: 2 }}>
                                                    Open Profile →
                                                </Text>
                                            </TouchableOpacity>
                                        ) : null}
                                    </View>
                                </View>
                            )}

                            {/* Payee Info & Copy / Edit Button */}
                            {effectiveUpi ? (
                                <View style={styles.payeeSection}>
                                    <Text style={{ fontSize: 13, color: colors.textSecondary }}>
                                        Paying to: <Text style={{ fontWeight: '700', color: colors.text }}>{payeeName}</Text>
                                    </Text>

                                    {isEditingUpi ? (
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, width: '100%' }}>
                                            <TextInput
                                                key={`qr-upi-${isEditingUpi}`}
                                                style={[
                                                    styles.upiInput,
                                                    {
                                                        flex: 1,
                                                        backgroundColor: isDark ? '#1a1a24' : '#ffffff',
                                                        color: colors.text,
                                                        borderColor: isDark ? '#3b3b4f' : '#cbd5e1',
                                                        paddingVertical: 5,
                                                        fontSize: 12,
                                                    }
                                                ]}
                                                placeholder="name@upi"
                                                placeholderTextColor={colors.textSecondary}
                                                defaultValue={customUpiId}
                                                onChangeText={setCustomUpiId}
                                                autoCapitalize="none"
                                                autoCorrect={false}
                                                spellCheck={false}
                                            />
                                            <TouchableOpacity
                                                onPress={handleSaveUpi}
                                                style={{ paddingHorizontal: 12, paddingVertical: 7, backgroundColor: colors.primary, borderRadius: 10 }}
                                            >
                                                <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 12 }}>Done</Text>
                                            </TouchableOpacity>
                                        </View>
                                    ) : (
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            <TouchableOpacity
                                                activeOpacity={0.7}
                                                onPress={handleCopyUpi}
                                                style={[styles.upiPill, { backgroundColor: isDark ? '#272732' : '#f1f5f9' }]}
                                            >
                                                <MaterialCommunityIcons name="content-copy" size={14} color={colors.primary} />
                                                <Text style={[styles.upiText, { color: colors.text }]} numberOfLines={1}>
                                                    {effectiveUpi}
                                                </Text>
                                                {copied ? (
                                                    <Text style={{ fontSize: 11, color: '#10b981', fontWeight: '700' }}>Copied!</Text>
                                                ) : null}
                                            </TouchableOpacity>

                                            <TouchableOpacity
                                                onPress={() => setIsEditingUpi(true)}
                                                style={{ padding: 6 }}
                                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                            >
                                                <MaterialCommunityIcons name="pencil-outline" size={15} color={colors.textSecondary} />
                                            </TouchableOpacity>
                                        </View>
                                    )}
                                </View>
                            ) : null}

                            <Text style={[styles.helperText, { color: colors.textSecondary }]}>
                                {effectiveUpi
                                    ? 'Point any UPI app camera (GPay, PhonePe, Paytm, BHIM) at this screen to pay.'
                                    : 'Once a UPI ID is entered, friends can scan the QR code to settle instantly.'}
                            </Text>

                            {/* Action Row 1: WhatsApp Share & Direct Pay App */}
                            <View style={[styles.actionRow, { marginBottom: 8 }]}>
                                <TouchableOpacity
                                    onPress={handleShareWhatsApp}
                                    style={[
                                        styles.specialBtn,
                                        { backgroundColor: '#25D366', opacity: effectiveUpi ? 1 : 0.6 }
                                    ]}
                                    activeOpacity={0.8}
                                >
                                    <MaterialCommunityIcons name="whatsapp" size={17} color="#ffffff" />
                                    <Text style={styles.specialBtnText}>WhatsApp</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={handleOpenInUpiApp}
                                    style={[
                                        styles.specialBtn,
                                        { backgroundColor: '#7c3aed', opacity: effectiveUpi ? 1 : 0.6 }
                                    ]}
                                    activeOpacity={0.8}
                                >
                                    <MaterialCommunityIcons name="lightning-bolt" size={17} color="#ffffff" />
                                    <Text style={styles.specialBtnText}>Open App</Text>
                                </TouchableOpacity>
                            </View>

                            {/* Action Row 2: Share Link & Done */}
                            <View style={styles.actionRow}>
                                <Button
                                    mode="outlined"
                                    onPress={handleShareLink}
                                    icon="share-variant-outline"
                                    textColor={colors.primary}
                                    disabled={!effectiveUpi}
                                    style={{ flex: 1, borderColor: colors.primary, borderRadius: 12 }}
                                >
                                    Share Link
                                </Button>
                                <Button
                                    mode="contained"
                                    onPress={onClose}
                                    style={{ flex: 1, backgroundColor: colors.primary, borderRadius: 12 }}
                                >
                                    Done
                                </Button>
                            </View>
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.75)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    modalCard: {
        width: '100%',
        maxWidth: 380,
        borderRadius: 24,
        padding: 20,
        alignItems: 'center',
        elevation: 10,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 10,
        maxHeight: '90%',
    },
    header: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 10,
    },
    title: {
        fontSize: 17,
        fontWeight: '800',
    },
    amountBanner: {
        width: '100%',
        borderRadius: 16,
        paddingVertical: 10,
        paddingHorizontal: 14,
        alignItems: 'center',
        marginBottom: 14,
    },
    amountLabel: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 1,
    },
    amountValue: {
        fontSize: 26,
        fontWeight: '900',
        marginTop: 2,
    },
    amountInput: {
        fontSize: 22,
        fontWeight: '900',
        borderWidth: 1.5,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 4,
        minWidth: 120,
        textAlign: 'center',
    },
    qrContainer: {
        backgroundColor: '#ffffff',
        padding: 14,
        borderRadius: 20,
        elevation: 3,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 6,
        marginBottom: 14,
    },
    missingUpiCard: {
        width: '100%',
        borderRadius: 18,
        borderWidth: 1,
        borderStyle: 'dashed',
        padding: 16,
        alignItems: 'center',
        marginBottom: 14,
    },
    missingUpiTitle: {
        fontSize: 15,
        fontWeight: '800',
        marginTop: 8,
        textAlign: 'center',
    },
    missingUpiSubtitle: {
        fontSize: 12,
        textAlign: 'center',
        marginTop: 4,
        lineHeight: 16,
    },
    upiInputRow: {
        flexDirection: 'row',
        alignItems: 'center',
        width: '100%',
        gap: 8,
        marginTop: 12,
    },
    upiInput: {
        flex: 1,
        borderWidth: 1,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 8,
        fontSize: 13,
        fontWeight: '600',
    },
    saveUpiBtn: {
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    tipBox: {
        flexDirection: 'column',
        alignItems: 'center',
        padding: 10,
        borderRadius: 12,
        marginTop: 12,
        width: '100%',
        gap: 2,
    },
    tipText: {
        fontSize: 11,
        textAlign: 'center',
        lineHeight: 15,
    },
    payeeSection: {
        width: '100%',
        alignItems: 'center',
        marginBottom: 6,
    },
    upiPill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 12,
        gap: 6,
        marginTop: 4,
    },
    upiText: {
        fontSize: 12,
        fontWeight: '600',
    },
    helperText: {
        fontSize: 11,
        textAlign: 'center',
        marginHorizontal: 12,
        marginBottom: 12,
        lineHeight: 16,
    },
    actionRow: {
        width: '100%',
        flexDirection: 'row',
        gap: 8,
    },
    specialBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 9,
        borderRadius: 12,
    },
    specialBtnText: {
        color: '#ffffff',
        fontSize: 13,
        fontWeight: '700',
    },
});
