// src/services/UpiService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Platform } from 'react-native';

const RECENT_UPI_KEY = '@clevercash_recent_upi_payees';

export interface RecentUpiPayee {
    upiId: string;
    name?: string;
    lastUsed: number;
}

export interface ParsedUpiData {
    upiId: string;
    name?: string;
    amount?: number;
    note?: string;
    currency?: string;
    raw: string;
}

export const POPULAR_UPI_HANDLES = [
    '@okhdfcbank',
    '@okaxis',
    '@okicici',
    '@oksbi',
    '@paytm',
    '@ybl',
    '@upi',
];

export interface UpiAppOption {
    id: 'generic' | 'gpay' | 'phonepe' | 'paytm' | 'payzapp' | 'bhim';
    name: string;
    icon: string;
    packageName?: string;
}

export const UPI_APPS: UpiAppOption[] = [
    { id: 'generic', name: 'Any UPI', icon: 'lightning-bolt' },
    { id: 'gpay', name: 'Google Pay', icon: 'google', packageName: 'com.google.android.apps.nbu.paisa.user' },
    { id: 'phonepe', name: 'PhonePe', icon: 'cellphone-wireless', packageName: 'com.phonepe.app' },
    { id: 'paytm', name: 'Paytm', icon: 'wallet-outline', packageName: 'net.one97.paytm' },
    { id: 'payzapp', name: 'PayZapp', icon: 'bank', packageName: 'com.hdfc.payzapp' },
];

/**
 * Parses any QR code data (BharatPe, Paytm, PhonePe, GPay, standard NPCI QR, or plain text).
 */
export const parseUpiQrCode = (qrData: string): ParsedUpiData | null => {
    if (!qrData) return null;
    const trimmed = qrData.trim();

    // 1. Standard upi://pay URI
    if (trimmed.toLowerCase().startsWith('upi://pay')) {
        try {
            const queryString = trimmed.includes('?') ? trimmed.split('?')[1] : '';
            const params = new URLSearchParams(queryString);
            const pa = params.get('pa') || '';
            const pn = params.get('pn') || '';
            const amStr = params.get('am') || '';
            const tn = params.get('tn') || '';
            const cu = params.get('cu') || 'INR';

            return {
                upiId: pa.trim(),
                name: pn ? decodeURIComponent(pn.replace(/\+/g, ' ')) : undefined,
                amount: amStr ? parseFloat(amStr) : undefined,
                note: tn ? decodeURIComponent(tn.replace(/\+/g, ' ')) : undefined,
                currency: cu,
                raw: trimmed,
            };
        } catch {
            const paMatch = trimmed.match(/[?&]pa=([^&]+)/i);
            const pnMatch = trimmed.match(/[?&]pn=([^&]+)/i);
            const amMatch = trimmed.match(/[?&]am=([^&]+)/i);
            const tnMatch = trimmed.match(/[?&]tn=([^&]+)/i);

            const pa = paMatch ? decodeURIComponent(paMatch[1]) : '';
            const pn = pnMatch ? decodeURIComponent(pnMatch[1].replace(/\+/g, ' ')) : undefined;
            const am = amMatch ? parseFloat(amMatch[1]) : undefined;
            const tn = tnMatch ? decodeURIComponent(tnMatch[1].replace(/\+/g, ' ')) : undefined;

            return {
                upiId: pa,
                name: pn,
                amount: am,
                note: tn,
                raw: trimmed,
            };
        }
    }

    // 2. Fallback: URL containing pa parameter
    if (trimmed.includes('pa=')) {
        const paMatch = trimmed.match(/[?&]pa=([^&]+)/i);
        const pnMatch = trimmed.match(/[?&]pn=([^&]+)/i);
        const amMatch = trimmed.match(/[?&]am=([^&]+)/i);
        if (paMatch) {
            return {
                upiId: decodeURIComponent(paMatch[1]),
                name: pnMatch ? decodeURIComponent(pnMatch[1].replace(/\+/g, ' ')) : undefined,
                amount: amMatch ? parseFloat(amMatch[1]) : undefined,
                raw: trimmed,
            };
        }
    }

    // 3. Bare UPI ID (e.g. "someone@okhdfcbank" or "9876543210@paytm")
    if (trimmed.includes('@') && !trimmed.includes(' ') && !trimmed.includes('/') && trimmed.length < 100) {
        return {
            upiId: trimmed,
            raw: trimmed,
        };
    }

    return null;
};

/**
 * Constructs standard NPCI UPI payment deep link:
 * upi://pay?pa=<vpa>&pn=<name>&am=<amount>&cu=INR&tn=<note>
 */
export const getUpiPaymentUrl = (
    upiId: string, 
    name: string, 
    amount: number, 
    note?: string,
    transactionRef?: string
): string => {
    const cleanUpi = (upiId || '').trim();
    // Strictly clean alphanumeric name (max 50 chars)
    const rawName = (name || 'Merchant').trim().replace(/[^a-zA-Z0-9 ]/g, '').slice(0, 50) || 'Merchant';
    const cleanName = encodeURIComponent(rawName);
    const cleanAmount = (amount || 0).toFixed(2);
    
    // Clean alphanumeric note without colons/parentheses that break PayZapp / bank app regex
    const rawNote = (note || 'CleverCash Payment').trim().replace(/[^a-zA-Z0-9 ]/g, '').slice(0, 50) || 'Payment';
    const cleanNote = encodeURIComponent(rawNote);

    // Strictly alphanumeric unique reference ID (mandatory for PayZapp and bank switches to avoid 'Payment failed')
    const cleanTr = (transactionRef || ('CC' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).substring(2, 7).toUpperCase())).slice(0, 32);

    return `upi://pay?pa=${cleanUpi}&pn=${cleanName}&am=${cleanAmount}&cu=INR&tn=${cleanNote}&tr=${cleanTr}&mode=02`;
};

/**
 * Returns validation status of a UPI ID string:
 * - 'empty': nothing entered
 * - 'valid': valid VPA or 8-10 digit UPI number
 * - 'missing_handle': user entered username/number but didn't add @bank
 * - 'invalid': contains spaces or illegal characters
 */
export type UpiValidationStatus = 'empty' | 'valid' | 'missing_handle' | 'invalid';

export const getUpiValidationStatus = (upiId: string): UpiValidationStatus => {
    if (!upiId) return 'empty';
    const trimmed = upiId.trim();
    if (trimmed.length === 0) return 'empty';
    if (trimmed.includes(' ')) return 'invalid';

    // Standard VPA: name@bank
    const upiRegex = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;
    if (upiRegex.test(trimmed)) return 'valid';

    // UPI Number (8-10 digits)
    const upiNumberRegex = /^[0-9]{8,10}$/;
    if (upiNumberRegex.test(trimmed)) return 'valid';

    // If has no @, could be missing handle
    if (!trimmed.includes('@') && /^[a-zA-Z0-9.\-_]{2,64}$/.test(trimmed)) {
        return 'missing_handle';
    }

    return 'invalid';
};

export const validateUpiId = (upiId: string): boolean => {
    const status = getUpiValidationStatus(upiId);
    return status === 'valid';
};

export const getRecentUpiPayees = async (): Promise<RecentUpiPayee[]> => {
    try {
        const raw = await AsyncStorage.getItem(RECENT_UPI_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

export const saveRecentUpiPayee = async (upiId: string, name?: string): Promise<void> => {
    try {
        const cleanUpi = (upiId || '').trim().toLowerCase();
        if (!cleanUpi) return;
        const current = await getRecentUpiPayees();
        const filtered = current.filter(p => p.upiId.toLowerCase() !== cleanUpi);
        const updated: RecentUpiPayee[] = [
            { upiId: cleanUpi, name: (name || '').trim(), lastUsed: Date.now() },
            ...filtered,
        ].slice(0, 8);
        await AsyncStorage.setItem(RECENT_UPI_KEY, JSON.stringify(updated));
    } catch {
        // Ignore storage errors
    }
};

export const clearRecentUpiPayees = async (): Promise<void> => {
    try {
        await AsyncStorage.removeItem(RECENT_UPI_KEY);
    } catch {
        // Ignore
    }
};

const PENDING_UPI_PAYMENT_KEY = '@clevercash_pending_upi_payment';

export interface PendingUpiPayment {
    amount: number;
    accountId: number;
    accountName: string;
    categoryId?: number | null;
    categoryName?: string;
    payeeName: string;
    upiId?: string;
    note?: string;
    timestamp: number;
}

export const savePendingUpiPayment = async (payment: PendingUpiPayment): Promise<void> => {
    try {
        await AsyncStorage.setItem(PENDING_UPI_PAYMENT_KEY, JSON.stringify(payment));
    } catch {
        // Ignore
    }
};

export const getPendingUpiPayment = async (): Promise<PendingUpiPayment | null> => {
    try {
        const raw = await AsyncStorage.getItem(PENDING_UPI_PAYMENT_KEY);
        if (!raw) return null;
        const parsed: PendingUpiPayment = JSON.parse(raw);
        // Valid for up to 30 minutes
        if (Date.now() - parsed.timestamp > 30 * 60 * 1000) {
            await clearPendingUpiPayment();
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
};

export const clearPendingUpiPayment = async (): Promise<void> => {
    try {
        await AsyncStorage.removeItem(PENDING_UPI_PAYMENT_KEY);
    } catch {
        // Ignore
    }
};

/**
 * Launches a specific UPI app or opens native app chooser directly WITHOUT requiring any UPI ID.
 * Perfect when the user wants to scan a QR code using Google Pay / PhonePe / Paytm directly!
 */
export const launchUpiAppDirect = async (appId: 'gpay' | 'phonepe' | 'paytm' | 'payzapp' | 'bhim' | 'generic'): Promise<boolean> => {
    if (Platform.OS === 'android') {
        const packageMap: Record<string, string | string[]> = {
            gpay: 'com.google.android.apps.nbu.paisa.user',
            phonepe: 'com.phonepe.app',
            paytm: 'net.one97.paytm',
            payzapp: ['com.hdfc.payzapp', 'com.hdfcbank.payzapp'],
            bhim: 'in.org.npci.upiapp',
        };
        const pkgEntry = packageMap[appId];
        const packages = Array.isArray(pkgEntry) ? pkgEntry : (pkgEntry ? [pkgEntry] : []);
        for (const pkg of packages) {
            const intentUrl = `intent:#Intent;package=${pkg};action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;end`;
            try {
                const canOpen = await Linking.canOpenURL(intentUrl).catch(() => true);
                if (canOpen) {
                    await Linking.openURL(intentUrl);
                    return true;
                }
            } catch {
                // Try next package variant
            }
        }
    }

    // Scheme fallbacks
    const schemeMap: Record<string, string> = {
        gpay: 'tez://',
        phonepe: 'phonepe://',
        paytm: 'paytmmp://',
        payzapp: 'upi://pay',
        bhim: 'upi://pay',
        generic: 'upi://pay',
    };
    const scheme = schemeMap[appId] || 'upi://pay';
    try {
        const canOpen = await Linking.canOpenURL(scheme).catch(() => false);
        if (canOpen) {
            await Linking.openURL(scheme);
            return true;
        }
        await Linking.openURL(scheme);
        return true;
    } catch {
        try {
            await Linking.openURL('upi://pay');
            return true;
        } catch {
            return false;
        }
    }
};

/**
 * Initiates payment with amount and payee, optionally targeting a specific UPI app.
 */
export const launchUpiPaymentWithApp = async (
    upiId: string, 
    name: string, 
    amount: number, 
    note?: string,
    targetApp: 'gpay' | 'phonepe' | 'paytm' | 'payzapp' | 'bhim' | 'generic' = 'generic'
): Promise<boolean> => {
    const cleanUpi = (upiId || '').trim();
    const rawName = (name || 'Merchant').trim().replace(/[^a-zA-Z0-9 ]/g, '').slice(0, 50) || 'Merchant';
    const cleanName = encodeURIComponent(rawName);
    const cleanAmount = (amount || 0).toFixed(2);
    const rawNote = (note || 'CleverCash Payment').trim().replace(/[^a-zA-Z0-9 ]/g, '').slice(0, 50) || 'Payment';
    const cleanNote = encodeURIComponent(rawNote);
    const cleanTr = ('CC' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).substring(2, 7).toUpperCase()).slice(0, 32);
    
    // Standard NPCI URI with mandatory tr (Transaction Reference ID) and mode=02 for PayZapp / bank apps
    const standardUpiUrl = `upi://pay?pa=${cleanUpi}&pn=${cleanName}&am=${cleanAmount}&cu=INR&tn=${cleanNote}&tr=${cleanTr}&mode=02`;
    
    if (Platform.OS === 'android' && targetApp !== 'generic') {
        const packageMap: Record<string, string | string[]> = {
            gpay: 'com.google.android.apps.nbu.paisa.user',
            phonepe: 'com.phonepe.app',
            paytm: 'net.one97.paytm',
            payzapp: ['com.hdfc.payzapp', 'com.hdfcbank.payzapp'],
            bhim: 'in.org.npci.upiapp',
        };
        const pkgEntry = packageMap[targetApp];
        const packages = Array.isArray(pkgEntry) ? pkgEntry : (pkgEntry ? [pkgEntry] : []);
        
        for (const pkg of packages) {
            const intentUrl = `intent://pay?pa=${cleanUpi}&pn=${cleanName}&am=${cleanAmount}&cu=INR&tn=${cleanNote}&tr=${cleanTr}&mode=02#Intent;scheme=upi;package=${pkg};end`;
            try {
                const canOpen = await Linking.canOpenURL(intentUrl).catch(() => true);
                if (canOpen) {
                    await Linking.openURL(intentUrl);
                    return true;
                }
            } catch {
                // Try next package variant
            }
        }
    }

    try {
        await Linking.openURL(standardUpiUrl);
        return true;
    } catch {
        return false;
    }
};
