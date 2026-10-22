// src/components/UpiQrDisplayModal.tsx
import React, { useState } from 'react';
import {
    View, StyleSheet, Modal, TouchableOpacity, Share,
    ToastAndroid, Platform, StatusBar,
} from 'react-native';
import { Text, IconButton, Button } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import * as Clipboard from 'expo-clipboard';
import { useAppTheme } from '../context/ThemeContext';
import { buildUpiQrString } from '../services/LocalSplitService';
import { UpiLogo } from './UpiLogo';

interface UpiQrDisplayModalProps {
    visible: boolean;
    onClose: () => void;
    upiId: string;
    amount: number;
    payeeName: string;
    groupName?: string;
    currencySymbol?: string;
}

export const UpiQrDisplayModal: React.FC<UpiQrDisplayModalProps> = ({
    visible,
    onClose,
    upiId,
    amount,
    payeeName,
    groupName,
    currencySymbol = '₹',
}) => {
    const { colors, isDark } = useAppTheme();
    const [copied, setCopied] = useState(false);

    if (!upiId) return null;

    const qrValue = buildUpiQrString(
        upiId,
        amount,
        payeeName || 'CleverSplit',
        groupName ? `${groupName} Settlement` : 'CleverSplit Settlement'
    );

    const handleCopyUpi = async () => {
        try {
            await Clipboard.setStringAsync(upiId);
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
        try {
            await Share.share({
                title: 'Pay via UPI',
                message: `Please pay ${currencySymbol}${amount.toFixed(2)} to ${payeeName} via UPI:\nUPI ID: ${upiId}\n\nPayment link: ${qrValue}`,
            });
        } catch (e) {
            console.warn('Share error:', e);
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
                <View style={[styles.modalCard, { backgroundColor: isDark ? '#1e1e24' : '#ffffff' }]}>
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

                    {/* Amount Banner */}
                    <View style={[styles.amountBanner, { backgroundColor: isDark ? '#132e22' : '#ecfdf5' }]}>
                        <Text style={[styles.amountLabel, { color: isDark ? '#34d399' : '#059669' }]}>
                            SETTLEMENT AMOUNT
                        </Text>
                        <Text style={[styles.amountValue, { color: isDark ? '#34d399' : '#059669' }]}>
                            {currencySymbol}{amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </Text>
                        {groupName ? (
                            <Text style={{ fontSize: 12, color: isDark ? '#a7f3d0' : '#065f46', marginTop: 2 }}>
                                For {groupName}
                            </Text>
                        ) : null}
                    </View>

                    {/* Pure White Container for QR Code (QR codes scan best with black on pure white) */}
                    <View style={styles.qrContainer}>
                        <QRCode
                            value={qrValue}
                            size={210}
                            color="#000000"
                            backgroundColor="#ffffff"
                        />
                    </View>

                    {/* Payee Info & Copy Button */}
                    <View style={styles.payeeSection}>
                        <Text style={{ fontSize: 13, color: colors.textSecondary }}>
                            Paying to: <Text style={{ fontWeight: '700', color: colors.text }}>{payeeName}</Text>
                        </Text>
                        <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={handleCopyUpi}
                            style={[styles.upiPill, { backgroundColor: isDark ? '#272732' : '#f1f5f9' }]}
                        >
                            <MaterialCommunityIcons name="content-copy" size={14} color={colors.primary} />
                            <Text style={[styles.upiText, { color: colors.text }]} numberOfLines={1}>
                                {upiId}
                            </Text>
                            {copied ? (
                                <Text style={{ fontSize: 11, color: '#10b981', fontWeight: '700' }}>Copied!</Text>
                            ) : null}
                        </TouchableOpacity>
                    </View>

                    <Text style={[styles.helperText, { color: colors.textSecondary }]}>
                        Point any UPI app camera (GPay, PhonePe, Paytm, BHIM) at this screen to pay.
                    </Text>

                    {/* Actions */}
                    <View style={styles.actionRow}>
                        <Button
                            mode="outlined"
                            onPress={handleShareLink}
                            icon="share-variant-outline"
                            textColor={colors.primary}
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
                </View>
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
    },
    header: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 12,
    },
    title: {
        fontSize: 17,
        fontWeight: '800',
    },
    amountBanner: {
        width: '100%',
        borderRadius: 16,
        paddingVertical: 12,
        paddingHorizontal: 16,
        alignItems: 'center',
        marginBottom: 16,
    },
    amountLabel: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 1,
    },
    amountValue: {
        fontSize: 28,
        fontWeight: '900',
        marginTop: 2,
    },
    qrContainer: {
        backgroundColor: '#ffffff',
        padding: 16,
        borderRadius: 20,
        elevation: 3,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 6,
        marginBottom: 16,
    },
    payeeSection: {
        width: '100%',
        alignItems: 'center',
        marginBottom: 8,
    },
    upiPill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 12,
        gap: 6,
        marginTop: 6,
    },
    upiText: {
        fontSize: 12,
        fontWeight: '600',
    },
    helperText: {
        fontSize: 11,
        textAlign: 'center',
        marginHorizontal: 16,
        marginBottom: 16,
        lineHeight: 16,
    },
    actionRow: {
        width: '100%',
        flexDirection: 'row',
        gap: 10,
    },
});

