// src/components/UpiQrScannerModal.tsx
import React, { useState } from 'react';
import { View, StyleSheet, Modal, TouchableOpacity, useWindowDimensions } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import { CameraView, useCameraPermissions, BarcodeScanningResult } from 'expo-camera';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { parseUpiQrCode, ParsedUpiData } from '../services/UpiService';

interface UpiQrScannerModalProps {
    visible: boolean;
    onClose: () => void;
    onScanSuccess: (data: ParsedUpiData) => void;
}

export const UpiQrScannerModal: React.FC<UpiQrScannerModalProps> = ({
    visible,
    onClose,
    onScanSuccess,
}) => {
    const insets = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    const scanBoxSize = Math.round(Math.min(Math.min(width, height) * 0.68, 280));
    const [permission, requestPermission] = useCameraPermissions();
    const [torchOn, setTorchOn] = useState(false);
    const [scanned, setScanned] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const handleClose = () => {
        setScanned(false);
        setErrorMessage(null);
        setTorchOn(false);
        onClose();
    };

    const handleBarcodeScanned = (result: BarcodeScanningResult) => {
        if (scanned || !result?.data) return;
        setScanned(true);

        const parsed = parseUpiQrCode(result.data);
        if (parsed && parsed.upiId) {
            onScanSuccess(parsed);
            handleClose();
        } else {
            setErrorMessage('Scanned QR code does not contain a valid UPI payment ID.');
            setTimeout(() => {
                setScanned(false);
                setErrorMessage(null);
            }, 2500);
        }
    };

    if (!visible) return null;

    return (
        <Modal
            visible={visible}
            animationType="slide"
            transparent={false}
            onRequestClose={handleClose}
        >
            <View style={styles.container}>
                {!permission ? (
                    <View style={styles.centerContainer}>
                        <ActivityIndicator size="large" color="#ffffff" />
                        <Text style={styles.loadingText}>Loading Camera...</Text>
                    </View>
                ) : !permission.granted ? (
                    <View style={[styles.centerContainer, { paddingHorizontal: 32 }]}>
                        <View style={styles.permissionIconBox}>
                            <MaterialCommunityIcons name="camera-off" size={44} color="#f87171" />
                        </View>
                        <Text style={styles.permissionTitle}>Camera Access Required</Text>
                        <Text style={styles.permissionDesc}>
                            CleverCash needs camera access to scan UPI QR codes at shops, restaurants, and bills.
                        </Text>
                        <Button
                            mode="contained"
                            onPress={requestPermission}
                            buttonColor="#10b981"
                            textColor="#ffffff"
                            style={styles.grantBtn}
                        >
                            Grant Camera Access
                        </Button>
                        <TouchableOpacity onPress={handleClose} style={{ marginTop: 20 }}>
                            <Text style={{ color: '#9ca3af', fontSize: 14, fontWeight: '700' }}>Cancel</Text>
                        </TouchableOpacity>
                    </View>
                ) : (
                    <View style={StyleSheet.absoluteFill}>
                        <CameraView
                            style={StyleSheet.absoluteFill}
                            facing="back"
                            enableTorch={torchOn}
                            barcodeScannerSettings={{
                                barcodeTypes: ['qr'],
                            }}
                            onBarcodeScanned={scanned ? undefined : handleBarcodeScanned}
                        />

                        {/* OVERLAY WITH CUTOUT */}
                        <View style={styles.overlay}>
                            {/* TOP BAR */}
                            <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
                                <TouchableOpacity
                                    activeOpacity={0.7}
                                    style={styles.iconBtn}
                                    onPress={handleClose}
                                >
                                    <MaterialCommunityIcons name="close" size={24} color="#ffffff" />
                                </TouchableOpacity>
                                <Text style={styles.headerTitle}>Scan UPI QR</Text>
                                <TouchableOpacity
                                    activeOpacity={0.7}
                                    style={[styles.iconBtn, torchOn && styles.iconBtnActive]}
                                    onPress={() => setTorchOn(!torchOn)}
                                >
                                    <MaterialCommunityIcons 
                                        name={torchOn ? 'flash' : 'flash-off'} 
                                        size={22} 
                                        color={torchOn ? '#facc15' : '#ffffff'} 
                                    />
                                </TouchableOpacity>
                            </View>

                            {/* CENTER SCANNER FRAME */}
                            <View style={styles.scanTargetContainer}>
                                <View style={[styles.scanTarget, { width: scanBoxSize, height: scanBoxSize }]}>
                                    {/* CORNER ACCENTS */}
                                    <View style={[styles.corner, styles.cornerTL]} />
                                    <View style={[styles.corner, styles.cornerTR]} />
                                    <View style={[styles.corner, styles.cornerBL]} />
                                    <View style={[styles.corner, styles.cornerBR]} />
                                </View>

                                {errorMessage ? (
                                    <View style={[styles.errorBanner, { maxWidth: scanBoxSize + 40 }]}>
                                        <MaterialCommunityIcons name="alert-circle" size={18} color="#ef4444" />
                                        <Text style={styles.errorText}>{errorMessage}</Text>
                                    </View>
                                ) : (
                                    <Text style={styles.hintText}>
                                        Point camera at any UPI QR code
                                    </Text>
                                )}
                            </View>

                            {/* BOTTOM FOOTER */}
                            <View style={[styles.footer, { paddingBottom: insets.bottom + 20 }]}>
                                <View style={styles.badgeRow}>
                                    <Text style={styles.badgeText}>Supports GPay • PhonePe • Paytm • BHIM QR</Text>
                                </View>
                            </View>
                        </View>
                    </View>
                )}
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#000000',
    },
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: '#111827',
    },
    loadingText: {
        color: '#ffffff',
        marginTop: 14,
        fontSize: 14,
        fontWeight: '600',
    },
    permissionIconBox: {
        width: 80,
        height: 80,
        borderRadius: 40,
        backgroundColor: 'rgba(239, 68, 68, 0.15)',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 20,
    },
    permissionTitle: {
        color: '#ffffff',
        fontSize: 19,
        fontWeight: '800',
        marginBottom: 8,
        textAlign: 'center',
    },
    permissionDesc: {
        color: '#9ca3af',
        fontSize: 13,
        textAlign: 'center',
        lineHeight: 19,
        marginBottom: 24,
    },
    grantBtn: {
        borderRadius: 12,
        paddingHorizontal: 12,
    },
    overlay: {
        flex: 1,
        justifyContent: 'space-between',
        backgroundColor: 'rgba(0, 0, 0, 0.45)',
    },
    topBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 20,
        paddingBottom: 16,
    },
    iconBtn: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    iconBtnActive: {
        backgroundColor: 'rgba(250, 204, 21, 0.25)',
    },
    headerTitle: {
        color: '#ffffff',
        fontSize: 17,
        fontWeight: '800',
    },
    scanTargetContainer: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    scanTarget: {
        borderRadius: 20,
        position: 'relative',
        backgroundColor: 'transparent',
    },
    corner: {
        position: 'absolute',
        width: 32,
        height: 32,
        borderColor: '#10b981',
    },
    cornerTL: {
        top: 0,
        left: 0,
        borderTopWidth: 4,
        borderLeftWidth: 4,
        borderTopLeftRadius: 16,
    },
    cornerTR: {
        top: 0,
        right: 0,
        borderTopWidth: 4,
        borderRightWidth: 4,
        borderTopRightRadius: 16,
    },
    cornerBL: {
        bottom: 0,
        left: 0,
        borderBottomWidth: 4,
        borderLeftWidth: 4,
        borderBottomLeftRadius: 16,
    },
    cornerBR: {
        bottom: 0,
        right: 0,
        borderBottomWidth: 4,
        borderRightWidth: 4,
        borderBottomRightRadius: 16,
    },
    hintText: {
        color: '#ffffff',
        fontSize: 13,
        fontWeight: '700',
        marginTop: 20,
        textAlign: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.6)',
        paddingHorizontal: 16,
        paddingVertical: 7,
        borderRadius: 20,
        overflow: 'hidden',
    },
    errorBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(239, 68, 68, 0.9)',
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 12,
        marginTop: 20,
        gap: 6,
    },
    errorText: {
        color: '#ffffff',
        fontSize: 11,
        fontWeight: '700',
        flex: 1,
    },
    footer: {
        alignItems: 'center',
        paddingHorizontal: 20,
    },
    badgeRow: {
        backgroundColor: 'rgba(255, 255, 255, 0.15)',
        paddingHorizontal: 14,
        paddingVertical: 7,
        borderRadius: 20,
    },
    badgeText: {
        color: '#f3f4f6',
        fontSize: 11,
        fontWeight: '700',
    },
});

