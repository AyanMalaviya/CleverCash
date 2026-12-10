// src/screens/PrivacyTermsScreen.tsx
import React, { useState, useMemo } from 'react';
import { useLocalSearchParams } from 'expo-router';
import {
    View,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    Linking,
    Alert,
} from 'react-native';
import { Card, Text, Divider } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { AppIcon3D } from '../components/AppIcon3D';

type ActiveTab = 'PRIVACY' | 'TERMS';

export default function PrivacyTermsScreen() {
    const localParams = useLocalSearchParams<{ initialTab?: string }>();
    const { t } = useLanguage();
    const { colors, isDark } = useAppTheme();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const initialTab: ActiveTab = localParams.initialTab === 'TERMS' ? 'TERMS' : 'PRIVACY';
    const [activeTab, setActiveTab] = useState<ActiveTab>(initialTab);

    const handleContactSupport = () => {
        const email = 'ayanmalaviya111@gmail.com';
        const subject = encodeURIComponent('CleverCash Privacy & Legal Inquiry');
        const mailUrl = `mailto:${email}?subject=${subject}`;
        Linking.openURL(mailUrl).catch(() => {
            Alert.alert(
                'Contact Privacy Team',
                'Please email our team directly at:\n\nayanmalaviya111@gmail.com'
            );
        });
    };

    return (
        <View style={styles.container}>
            {/* Tab Selector Header */}
            <View style={styles.tabSelectorContainer}>
                <View style={styles.tabPillWrapper}>
                    <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => setActiveTab('PRIVACY')}
                        style={[styles.tabBtn, activeTab === 'PRIVACY' && styles.tabBtnActive]}
                    >
                        <MaterialCommunityIcons
                            name="shield-check"
                            size={16}
                            color={activeTab === 'PRIVACY' ? '#ffffff' : colors.textSecondary}
                            style={{ marginRight: 6 }}
                        />
                        <Text style={[styles.tabBtnText, activeTab === 'PRIVACY' && styles.tabBtnTextActive]}>
                            {t('settings.privacy') && t('settings.privacy') !== 'settings.privacy' ? t('settings.privacy') : 'Privacy Policy'}
                        </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => setActiveTab('TERMS')}
                        style={[styles.tabBtn, activeTab === 'TERMS' && styles.tabBtnActive]}
                    >
                        <MaterialCommunityIcons
                            name="file-document-outline"
                            size={16}
                            color={activeTab === 'TERMS' ? '#ffffff' : colors.textSecondary}
                            style={{ marginRight: 6 }}
                        />
                        <Text style={[styles.tabBtnText, activeTab === 'TERMS' && styles.tabBtnTextActive]}>
                            {t('settings.terms') && t('settings.terms') !== 'settings.terms' ? t('settings.terms') : 'Terms of Service'}
                        </Text>
                    </TouchableOpacity>
                </View>
            </View>

            <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={[
                    styles.scrollContent,
                    { paddingBottom: Math.max(insets.bottom, 24) + 40 }
                ]}
            >
                {/* ─── Hero Summary Badge ─── */}
                <Card style={[styles.heroCard, { backgroundColor: activeTab === 'PRIVACY' ? (isDark ? '#064e3b' : '#ecfdf5') : (isDark ? '#1e1b4b' : '#eef2ff') }]}>
                    <View style={styles.heroRow}>
                        <AppIcon3D
                            name={activeTab === 'PRIVACY' ? "shield" : "help"}
                            size="large"
                            customColor={activeTab === 'PRIVACY' ? colors.success : undefined}
                        />
                        <View style={{ flex: 1, marginLeft: 14 }}>
                            <Text style={[styles.heroTitle, { color: colors.text }]}>
                                {activeTab === 'PRIVACY' ? "100% On-Device & Private" : "Fair, Transparent & Secure"}
                            </Text>
                            <Text style={[styles.heroSubtitle, { color: colors.textSecondary }]}>
                                {activeTab === 'PRIVACY'
                                    ? "Zero tracking, zero data selling. Your money data stays strictly in your possession."
                                    : "Terms governing software use, personal budgeting disclaimers, and debt settlement."
                                }
                            </Text>
                        </View>
                    </View>
                    <View style={styles.badgeRow}>
                        <View style={[styles.pillBadge, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#ffffff' }]}>
                            <Text style={[styles.pillBadgeText, { color: activeTab === 'PRIVACY' ? (isDark ? colors.success : '#059669') : colors.primary }]}>
                                {activeTab === 'PRIVACY' ? "No Ads • No Brokers" : "Self-Hosted Utility"}
                            </Text>
                        </View>
                        <View style={[styles.pillBadge, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#ffffff', marginLeft: 8 }]}>
                            <Text style={[styles.pillBadgeText, { color: activeTab === 'PRIVACY' ? (isDark ? colors.success : '#059669') : colors.primary }]}>
                                Updated October 2026
                            </Text>
                        </View>
                    </View>
                </Card>

                {activeTab === 'PRIVACY' ? (
                    /* ════════════════════════════════════════════════════════
                       PRIVACY POLICY CONTENT
                       ════════════════════════════════════════════════════════ */
                    <View style={styles.documentBody}>
                        {/* Section 1 */}
                        <Card style={styles.docCard}>
                            <View style={styles.docHeaderRow}>
                                <View style={[styles.sectionNumberBox, { backgroundColor: colors.primary }]}>
                                    <Text style={styles.sectionNumberText}>1</Text>
                                </View>
                                <View style={{ flex: 1, marginLeft: 10 }}>
                                    <Text style={styles.docCardTitle}>Local-First Architecture & Data Ownership</Text>
                                    <Text style={styles.docCardSubtitle}>Your financial information lives on your device</Text>
                                </View>
                            </View>
                            <Divider style={styles.docDivider} />
                            <Text style={styles.docParagraph}>
                                CleverCash is designed with a fundamental commitment to user privacy. All your financial data—including bank accounts, cash wallets, credit balances, individual transactions, categories, spending budgets, receipt photos, and peer debts (IOUs)—is stored exclusively in a local SQLite database on your physical device.
                            </Text>
                            <View style={styles.bulletList}>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="check-circle" size={16} color={colors.success} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>No Central Database: </Text>
                                        We do not operate backend servers that store, mirror, or inspect your personal ledger.
                                    </Text>
                                </View>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="check-circle" size={16} color={colors.success} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>No Required Registration: </Text>
                                        You do not need to create an account or provide an email to use CleverCash&apos;s full expense tracking capabilities.
                                    </Text>
                                </View>
                            </View>
                        </Card>

                        {/* Section 2 */}
                        <Card style={styles.docCard}>
                            <View style={styles.docHeaderRow}>
                                <View style={[styles.sectionNumberBox, { backgroundColor: colors.primary }]}>
                                    <Text style={styles.sectionNumberText}>2</Text>
                                </View>
                                <View style={{ flex: 1, marginLeft: 10 }}>
                                    <Text style={styles.docCardTitle}>Zero Third-Party Advertising & Tracking</Text>
                                    <Text style={styles.docCardSubtitle}>We do not sell, rent, or monetize your records</Text>
                                </View>
                            </View>
                            <Divider style={styles.docDivider} />
                            <Text style={styles.docParagraph}>
                                Unlike traditional banking and fintech apps that monetize user spending habits, CleverCash maintains a strict Zero-Telemetry policy:
                            </Text>
                            <View style={styles.bulletList}>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="close-circle" size={16} color={colors.error} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>Zero Advertising SDKs: </Text>
                                        There are no advertising networks, behavioral profiling trackers, or ad-targeting pixels embedded in this app.
                                    </Text>
                                </View>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="close-circle" size={16} color={colors.error} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>Zero Data Selling: </Text>
                                        We never share, license, or sell your transaction history or spending habits with any third-party data broker or financial service.
                                    </Text>
                                </View>
                            </View>
                        </Card>

                        {/* Section 3 */}
                        <Card style={styles.docCard}>
                            <View style={styles.docHeaderRow}>
                                <View style={[styles.sectionNumberBox, { backgroundColor: colors.primary }]}>
                                    <Text style={styles.sectionNumberText}>3</Text>
                                </View>
                                <View style={{ flex: 1, marginLeft: 10 }}>
                                    <Text style={styles.docCardTitle}>Google Drive Cloud Sync & Encryption</Text>
                                    <Text style={styles.docCardSubtitle}>Private app storage with end-to-end master password</Text>
                                </View>
                            </View>
                            <Divider style={styles.docDivider} />
                            <Text style={styles.docParagraph}>
                                If you choose to enable Google Drive Cloud Backups:
                            </Text>
                            <View style={styles.bulletList}>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="shield-lock-outline" size={16} color={colors.primary} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>Per-File Google Drive Access: </Text>
                                        CleverCash requests only the minimal `drive.file` scope on your Google Drive, granting access solely to backup files that CleverCash itself creates. It cannot view, modify, or delete any of your other Google Drive files.
                                    </Text>
                                </View>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="shield-lock-outline" size={16} color={colors.primary} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>AES-256 Cloud Encryption: </Text>
                                        When you set an auto-backup password, your database is encrypted client-side using industry-standard AES-256 before upload. Even Google cannot read your backup contents without your master key.
                                    </Text>
                                </View>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="shield-lock-outline" size={16} color={colors.primary} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>Custom Retention & Frequency: </Text>
                                        You configure exactly how many days of backups to retain in the cloud, automatically deleting older files to preserve your cloud storage.
                                    </Text>
                                </View>
                            </View>
                        </Card>

                        {/* Section 4 */}
                        <Card style={styles.docCard}>
                            <View style={styles.docHeaderRow}>
                                <View style={[styles.sectionNumberBox, { backgroundColor: colors.primary }]}>
                                    <Text style={styles.sectionNumberText}>4</Text>
                                </View>
                                <View style={{ flex: 1, marginLeft: 10 }}>
                                    <Text style={styles.docCardTitle}>Device Permissions & Hardware Security</Text>
                                    <Text style={styles.docCardSubtitle}>How device features are safely utilized</Text>
                                </View>
                            </View>
                            <Divider style={styles.docDivider} />
                            <View style={styles.bulletList}>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="fingerprint" size={16} color={colors.primary} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>Biometrics & App Lock: </Text>
                                        CleverCash uses native platform APIs (Android BiometricPrompt / iOS Face ID & Touch ID). Biometric fingerprints and facial geometry are handled directly by your device&apos;s hardware Secure Enclave. The app never receives or stores your biometric template.
                                    </Text>
                                </View>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="camera-outline" size={16} color={colors.primary} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>Camera & Photos: </Text>
                                        Used solely when you explicitly snap or pick a receipt image to attach to an expense. Images are copied strictly into the app&apos;s local sandbox storage.
                                    </Text>
                                </View>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="bell-outline" size={16} color={colors.primary} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>Notifications: </Text>
                                        Used strictly for user-configured reminders (e.g., daily expense logging prompt, budget limit warnings, and scheduled payment dues). No marketing or promotional push notifications are ever sent.
                                    </Text>
                                </View>
                            </View>
                        </Card>

                        {/* Section 5 */}
                        <Card style={styles.docCard}>
                            <View style={styles.docHeaderRow}>
                                <View style={[styles.sectionNumberBox, { backgroundColor: colors.primary }]}>
                                    <Text style={styles.sectionNumberText}>5</Text>
                                </View>
                                <View style={{ flex: 1, marginLeft: 10 }}>
                                    <Text style={styles.docCardTitle}>Data Portability, Export & Total Deletion Rights</Text>
                                    <Text style={styles.docCardSubtitle}>You maintain 100% control over your data</Text>
                                </View>
                            </View>
                            <Divider style={styles.docDivider} />
                            <Text style={styles.docParagraph}>
                                You have complete sovereignty over your records at all times:
                            </Text>
                            <View style={styles.bulletList}>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="database-export" size={16} color={colors.success} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>Instant Local Export: </Text>
                                        Export your entire transaction ledger, accounts, categories, and debts as a JSON file anytime.
                                    </Text>
                                </View>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="delete-forever" size={16} color={colors.error} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>Full Factory Wipe: </Text>
                                        You can permanently erase all stored records by navigating to Settings &gt; Backup &amp; Restore &gt; &quot;Erase All App Data&quot;. This operation immediately wipes the local SQLite database.
                                    </Text>
                                </View>
                            </View>
                        </Card>
                    </View>
                ) : (
                    /* ════════════════════════════════════════════════════════
                       TERMS OF SERVICE CONTENT
                       ════════════════════════════════════════════════════════ */
                    <View style={styles.documentBody}>
                        {/* Section 1 */}
                        <Card style={styles.docCard}>
                            <View style={styles.docHeaderRow}>
                                <View style={[styles.sectionNumberBox, { backgroundColor: colors.primary }]}>
                                    <Text style={styles.sectionNumberText}>1</Text>
                                </View>
                                <View style={{ flex: 1, marginLeft: 10 }}>
                                    <Text style={styles.docCardTitle}>Acceptance of Terms</Text>
                                    <Text style={styles.docCardSubtitle}>Agreement between you and CleverCash</Text>
                                </View>
                            </View>
                            <Divider style={styles.docDivider} />
                            <Text style={styles.docParagraph}>
                                By downloading, installing, accessing, or using CleverCash, you agree to be bound by these Terms of Service. If you do not agree to these terms, please discontinue use of the application and uninstall it from your device.
                            </Text>
                        </Card>

                        {/* Section 2 */}
                        <Card style={styles.docCard}>
                            <View style={styles.docHeaderRow}>
                                <View style={[styles.sectionNumberBox, { backgroundColor: colors.primary }]}>
                                    <Text style={styles.sectionNumberText}>2</Text>
                                </View>
                                <View style={{ flex: 1, marginLeft: 10 }}>
                                    <Text style={styles.docCardTitle}>Financial Disclaimer & Tool Nature</Text>
                                    <Text style={styles.docCardSubtitle}>Self-managed personal expense logging</Text>
                                </View>
                            </View>
                            <Divider style={styles.docDivider} />
                            <Text style={styles.docParagraph}>
                                CleverCash is a private, self-hosted record-keeping and debt calculation tool designed for personal productivity and expense organization.
                            </Text>
                            <View style={styles.bulletList}>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="alert-circle-outline" size={16} color={colors.warning} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>Not a Bank or Financial Institution: </Text>
                                        CleverCash does not hold deposits, manage escrow accounts, or provide banking services.
                                    </Text>
                                </View>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="alert-circle-outline" size={16} color={colors.warning} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>No Financial Advisory: </Text>
                                        Insights, budget warnings, and reports are generated purely from user-entered figures and should not be construed as certified financial, investment, or legal advice.
                                    </Text>
                                </View>
                            </View>
                        </Card>

                        {/* Section 3 */}
                        <Card style={styles.docCard}>
                            <View style={styles.docHeaderRow}>
                                <View style={[styles.sectionNumberBox, { backgroundColor: colors.primary }]}>
                                    <Text style={styles.sectionNumberText}>3</Text>
                                </View>
                                <View style={{ flex: 1, marginLeft: 10 }}>
                                    <Text style={styles.docCardTitle}>UPI Payments & Third-Party Applications</Text>
                                    <Text style={styles.docCardSubtitle}>How settlements and money transfers operate</Text>
                                </View>
                            </View>
                            <Divider style={styles.docDivider} />
                            <Text style={styles.docParagraph}>
                                CleverCash includes deep-linking features that generate standard Unified Payments Interface (UPI) payment intents and QR codes to assist with settling peer debts and group splits:
                            </Text>
                            <View style={styles.bulletList}>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="qrcode-scan" size={16} color={colors.primary} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>External Payment Processing: </Text>
                                        When you tap &quot;Pay via UPI&quot;, CleverCash opens your installed payment apps (such as Google Pay, PhonePe, Paytm, BHIM, or your bank&apos;s app). All monetary transfers are processed independently over the National Payments Corporation of India (NPCI) and banking networks.
                                    </Text>
                                </View>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="qrcode-scan" size={16} color={colors.primary} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>No Intermediary Custody: </Text>
                                        CleverCash never holds, routes, or touches your money. We are not liable for transaction errors, chargebacks, or disputes arising within external payment apps.
                                    </Text>
                                </View>
                            </View>
                        </Card>

                        {/* Section 4 */}
                        <Card style={styles.docCard}>
                            <View style={styles.docHeaderRow}>
                                <View style={[styles.sectionNumberBox, { backgroundColor: colors.primary }]}>
                                    <Text style={styles.sectionNumberText}>4</Text>
                                </View>
                                <View style={{ flex: 1, marginLeft: 10 }}>
                                    <Text style={styles.docCardTitle}>User Responsibilities & Security</Text>
                                    <Text style={styles.docCardSubtitle}>Securing your device and maintaining backups</Text>
                                </View>
                            </View>
                            <Divider style={styles.docDivider} />
                            <Text style={styles.docParagraph}>
                                Because CleverCash is 100% local-first:
                            </Text>
                            <View style={styles.bulletList}>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="cellphone-key" size={16} color={colors.primary} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>Device Security: </Text>
                                        You are responsible for securing your device with a lock screen PIN, fingerprint, or Face ID to prevent unauthorized physical access.
                                    </Text>
                                </View>
                                <View style={styles.bulletItem}>
                                    <MaterialCommunityIcons name="cloud-upload-outline" size={16} color={colors.primary} style={styles.bulletIcon} />
                                    <Text style={styles.bulletText}>
                                        <Text style={{ fontWeight: '700' }}>Backup Maintenance: </Text>
                                        If your device is lost, damaged, or factory reset without an active Google Drive sync or local file export, CleverCash cannot recover your data.
                                    </Text>
                                </View>
                            </View>
                        </Card>

                        {/* Section 5 */}
                        <Card style={styles.docCard}>
                            <View style={styles.docHeaderRow}>
                                <View style={[styles.sectionNumberBox, { backgroundColor: colors.primary }]}>
                                    <Text style={styles.sectionNumberText}>5</Text>
                                </View>
                                <View style={{ flex: 1, marginLeft: 10 }}>
                                    <Text style={styles.docCardTitle}>Modifications to the Service</Text>
                                    <Text style={styles.docCardSubtitle}>Software updates and terms revisions</Text>
                                </View>
                            </View>
                            <Divider style={styles.docDivider} />
                            <Text style={styles.docParagraph}>
                                We reserve the right to modify, enhance, or discontinue features of CleverCash at any time. Continued use of the application after terms or policy updates constitutes acceptance of the modified terms.
                            </Text>
                        </Card>
                    </View>
                )}

                {/* ─── Contact Privacy & Legal Team ─── */}
                <Card style={styles.supportCard}>
                    <View style={styles.supportRow}>
                        <View style={[styles.supportIconBg, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#eef2ff' }]}>
                            <MaterialCommunityIcons name="email-check-outline" size={24} color={colors.primary} />
                        </View>
                        <View style={{ flex: 1, marginLeft: 14 }}>
                            <Text style={styles.supportTitle}>Questions Regarding Privacy or Terms?</Text>
                            <Text style={styles.supportSubtitle}>
                                We welcome any inquiries regarding our on-device security practices, data handling, or terms.
                            </Text>
                        </View>
                    </View>
                    <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={handleContactSupport}
                        style={[styles.contactBtn, { backgroundColor: colors.primary }]}
                    >
                        <MaterialCommunityIcons name="email-fast-outline" size={18} color={colors.onPrimary} style={{ marginRight: 8 }} />
                        <Text style={[styles.contactBtnText, { color: colors.onPrimary }]}>Email Legal & Privacy Team</Text>
                    </TouchableOpacity>
                </Card>
            </ScrollView>
        </View>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    tabSelectorContainer: {
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 8,
        backgroundColor: colors.background,
    },
    tabPillWrapper: {
        flexDirection: 'row',
        backgroundColor: colors.surfaceVariant,
        borderRadius: 14,
        padding: 4,
        borderWidth: 1,
        borderColor: colors.border,
    },
    tabBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
        borderRadius: 10,
    },
    tabBtnActive: {
        backgroundColor: colors.primary,
        elevation: 2,
    },
    tabBtnText: {
        fontSize: 13,
        fontWeight: '700',
        color: colors.textSecondary,
    },
    tabBtnTextActive: {
        color: colors.onPrimary,
    },
    scrollContent: {
        paddingHorizontal: 16,
        paddingTop: 8,
    },
    heroCard: {
        borderRadius: 18,
        padding: 16,
        marginBottom: 16,
        elevation: 1,
    },
    heroRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    heroIconBox: {
        width: 48,
        height: 48,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
    },
    heroTitle: {
        fontSize: 16,
        fontWeight: '800',
        letterSpacing: -0.2,
    },
    heroSubtitle: {
        fontSize: 12,
        marginTop: 3,
        lineHeight: 17,
    },
    badgeRow: {
        flexDirection: 'row',
        marginTop: 12,
    },
    pillBadge: {
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 8,
    },
    pillBadgeText: {
        fontSize: 11,
        fontWeight: '700',
    },
    documentBody: {
        gap: 14,
    },
    docCard: {
        borderRadius: 16,
        padding: 16,
        backgroundColor: isDark ? colors.surface : '#ffffff',
        elevation: 1,
        borderWidth: 1,
        borderColor: colors.border,
    },
    docHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    sectionNumberBox: {
        width: 28,
        height: 28,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
    },
    sectionNumberText: {
        fontSize: 13,
        fontWeight: '800',
        color: colors.onPrimary,
    },
    docCardTitle: {
        fontSize: 15,
        fontWeight: '800',
        color: colors.text,
    },
    docCardSubtitle: {
        fontSize: 12,
        color: colors.textSecondary,
        marginTop: 2,
    },
    docDivider: {
        marginVertical: 12,
        backgroundColor: colors.divider,
    },
    docParagraph: {
        fontSize: 13,
        lineHeight: 20,
        color: colors.text,
        marginBottom: 10,
    },
    bulletList: {
        gap: 10,
    },
    bulletItem: {
        flexDirection: 'row',
        alignItems: 'flex-start',
    },
    bulletIcon: {
        marginTop: 2,
        marginRight: 8,
    },
    bulletText: {
        flex: 1,
        fontSize: 12.5,
        lineHeight: 18,
        color: colors.text,
    },
    supportCard: {
        borderRadius: 16,
        padding: 16,
        marginTop: 16,
        backgroundColor: isDark ? colors.surface : '#ffffff',
        borderWidth: 1,
        borderColor: colors.border,
        elevation: 1,
    },
    supportRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 14,
    },
    supportIconBg: {
        width: 44,
        height: 44,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    supportTitle: {
        fontSize: 14,
        fontWeight: '800',
        color: colors.text,
    },
    supportSubtitle: {
        fontSize: 12,
        color: colors.textSecondary,
        marginTop: 2,
        lineHeight: 16,
    },
    contactBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        borderRadius: 12,
    },
    contactBtnText: {
        fontSize: 13,
        fontWeight: '700',
        color: colors.onPrimary,
    },
});
