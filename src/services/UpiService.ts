// src/services/UpiService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, Linking, Platform } from 'react-native';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Clipboard from 'expo-clipboard';
import {
    isNativeUpiLauncherAvailable,
    isUpiPackageInstalled,
    launchNativeUpiIntent,
    openNativeApplication,
} from '../../modules/upi-launcher';

const RECENT_UPI_KEY = '@clevercash_recent_upi_payees';
const PENDING_UPI_PAYMENT_KEY = '@clevercash_pending_upi_payment';

export type UpiAppId = 'generic' | 'gpay' | 'phonepe' | 'paytm' | 'payzapp' | 'bhim';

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
    mc?: string;
    aid?: string;
    orgid?: string;
    mode?: string;
    tr?: string;
    tid?: string;
    ver?: string;
    purpose?: string;
    sign?: string;
    hasMerchantMeta?: boolean;
    hasSignature?: boolean;
    raw: string;
}

export interface UpiAppOption {
    id: UpiAppId;
    name: string;
    icon: string;
    packageName?: string;
}

export const UPI_PACKAGE_MAP: Record<Exclude<UpiAppId, 'generic'>, string[]> = {
    gpay: ['com.google.android.apps.nbu.paisa.user'],
    phonepe: ['com.phonepe.app'],
    paytm: ['net.one97.paytm'],
    payzapp: ['com.hdfcbank.payzapp', 'com.enstage.wibmo.hdfc'],
    bhim: ['in.org.npci.upiapp'],
};

export const POPULAR_UPI_HANDLES = [
    '@okhdfcbank',
    '@okaxis',
    '@okicici',
    '@oksbi',
    '@paytm',
    '@ybl',
    '@upi',
];

export const UPI_APPS: UpiAppOption[] = [
    { id: 'generic', name: 'Any UPI', icon: 'lightning-bolt' },
    { id: 'gpay', name: 'Google Pay', icon: 'google', packageName: 'com.google.android.apps.nbu.paisa.user' },
    { id: 'phonepe', name: 'PhonePe', icon: 'cellphone-wireless', packageName: 'com.phonepe.app' },
    { id: 'paytm', name: 'Paytm', icon: 'wallet-outline', packageName: 'net.one97.paytm' },
    { id: 'payzapp', name: 'PayZapp', icon: 'bank', packageName: 'com.hdfcbank.payzapp' },
];

export interface BuildUpiUrlOptions {
    omitAmount?: boolean;
    scannedQr?: ParsedUpiData | null;
}

export interface UpiLaunchPayload {
    url: string;
    usedOriginalSignedQr: boolean;
    signedAmountNotPrefilled: boolean;
}

export type UpiResultStatus =
    | 'SUCCESS'
    | 'FAILURE'
    | 'SUBMITTED'
    | 'CANCELLED'
    | 'OK'
    | 'OPENED_UNKNOWN'
    | 'UNSUPPORTED'
    | 'ERROR';

export interface UpiExecutionResult {
    launched: boolean;
    status: UpiResultStatus;
    response?: string | null;
    usedOriginalSignedQr?: boolean;
    signedAmountNotPrefilled?: boolean;
}

/**
 * Strips special characters (colons, emojis, parentheses, ampersands) that break
 * strict NPCI/PayZapp/bank intent parsers while retaining clean readable text.
 */
export const sanitizeUpiText = (
    text: string | undefined | null,
    fallback: string,
    maxLen: number = 50
): string => {
    const cleaned = (text || '')
        .trim()
        .replace(/[^a-zA-Z0-9 .\-_]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLen);
    return cleaned || fallback;
};

const safeDecodeParam = (val: string, convertPlusToSpace: boolean): string => {
    try {
        const prepared = convertPlusToSpace ? val.replace(/\+/g, ' ') : val;
        return decodeURIComponent(prepared);
    } catch {
        return convertPlusToSpace ? val.replace(/\+/g, ' ') : val;
    }
};

const extractRawQueryParams = (queryString: string): Record<string, string> => {
    const map: Record<string, string> = {};
    if (!queryString) return map;
    for (const part of queryString.split('&')) {
        if (!part) continue;
        const eqIdx = part.indexOf('=');
        if (eqIdx === -1) continue;
        const key = safeDecodeParam(part.slice(0, eqIdx), false).trim().toLowerCase();
        const rawVal = part.slice(eqIdx + 1);
        if (key) {
            map[key] = rawVal;
        }
    }
    return map;
};

/**
 * Parses any QR code data (BharatPe, Paytm, PhonePe, GPay Business, standard NPCI QR, or plain VPA).
 * Preserves merchant metadata & Base64 signatures intact without turning '+' into spaces.
 */
export const parseUpiQrCode = (qrData: string): ParsedUpiData | null => {
    if (!qrData) return null;
    const trimmed = qrData.trim();
    const lower = trimmed.toLowerCase();

    if (lower.startsWith('upi://pay') || lower.includes('pa=')) {
        const qIdx = trimmed.indexOf('?');
        const queryString = qIdx !== -1 ? trimmed.slice(qIdx + 1) : trimmed;
        const rawMap = extractRawQueryParams(queryString);

        if (rawMap.pa) {
            const pa = safeDecodeParam(rawMap.pa, false).trim();
            const pn = rawMap.pn ? safeDecodeParam(rawMap.pn, true).trim() : undefined;
            const amStr = rawMap.am ? safeDecodeParam(rawMap.am, false).trim() : '';
            const tn = rawMap.tn ? safeDecodeParam(rawMap.tn, true).trim() : undefined;
            const cu = rawMap.cu ? safeDecodeParam(rawMap.cu, false).trim() : 'INR';
            const parsedAmount = amStr ? parseFloat(amStr) : undefined;

            const mc = rawMap.mc ? safeDecodeParam(rawMap.mc, false).trim() : undefined;
            const aid = rawMap.aid ? safeDecodeParam(rawMap.aid, false).trim() : undefined;
            const orgid = rawMap.orgid ? safeDecodeParam(rawMap.orgid, false).trim() : undefined;
            const mode = rawMap.mode ? safeDecodeParam(rawMap.mode, false).trim() : undefined;
            const tr = rawMap.tr ? safeDecodeParam(rawMap.tr, false).trim() : undefined;
            const tid = rawMap.tid ? safeDecodeParam(rawMap.tid, false).trim() : undefined;
            const ver = rawMap.ver ? safeDecodeParam(rawMap.ver, false).trim() : undefined;
            const purpose = rawMap.purpose ? safeDecodeParam(rawMap.purpose, false).trim() : undefined;
            const sign = rawMap.sign ? rawMap.sign.trim() : undefined;

            const normalizedRaw = lower.startsWith('upi://')
                ? trimmed
                : `upi://pay?${queryString}`;

            return {
                upiId: pa,
                name: pn || undefined,
                amount: parsedAmount && !isNaN(parsedAmount) && parsedAmount > 0 ? parsedAmount : undefined,
                note: tn || undefined,
                currency: cu || 'INR',
                mc,
                aid,
                orgid,
                mode,
                tr,
                tid,
                ver,
                purpose,
                sign,
                hasMerchantMeta: Boolean(mc || aid || orgid),
                hasSignature: Boolean(sign),
                raw: normalizedRaw,
            };
        }
    }

    if (trimmed.includes('@') && !trimmed.includes(' ') && !trimmed.includes('/') && trimmed.length < 100) {
        return {
            upiId: trimmed,
            raw: trimmed,
        };
    }

    return null;
};

/**
 * Constructs an NPCI-compliant UPI payment deep link.
 * - Preserves cryptographically signed merchant QRs verbatim so GPay & PayZapp signature checks pass.
 * - Preserves unsigned static merchant QRs' merchant tags (mc, aid, orgid) with amount added.
 * - Uses clean P2P URI without bogus mode=02 or synthetic tr= flags that cause GPay/PayZapp rejections.
 * - Omits am when amount <= 0 or omitAmount=true, and keeps '@' unencoded in pa.
 */
export const buildUpiLaunchPayload = (
    upiId: string,
    name: string,
    amount: number,
    note?: string,
    options?: BuildUpiUrlOptions
): UpiLaunchPayload => {
    const cleanUpi = (upiId || '').replace(/\s+/g, '');
    const omitAmount = Boolean(options?.omitAmount) || !amount || isNaN(amount) || amount <= 0;
    const scannedQr = options?.scannedQr;

    const qrMatchesPayee = Boolean(
        scannedQr &&
        scannedQr.upiId &&
        scannedQr.upiId.trim().toLowerCase() === cleanUpi.toLowerCase()
    );

    if (qrMatchesPayee && scannedQr) {
        if (scannedQr.hasSignature && scannedQr.raw.toLowerCase().startsWith('upi://pay')) {
            const sameAmount =
                typeof scannedQr.amount === 'number' &&
                !omitAmount &&
                Math.abs(scannedQr.amount - amount) < 0.01;
            const qrHadNoFixedAmount = scannedQr.amount === undefined;

            if (sameAmount || qrHadNoFixedAmount) {
                return {
                    url: scannedQr.raw,
                    usedOriginalSignedQr: true,
                    signedAmountNotPrefilled: qrHadNoFixedAmount && !omitAmount,
                };
            }
        }

        if (scannedQr.hasMerchantMeta) {
            const cleanPn = encodeURIComponent(sanitizeUpiText(name || scannedQr.name, 'Merchant', 50));
            const cleanTn = encodeURIComponent(sanitizeUpiText(note || scannedQr.note, 'Payment', 50));
            const parts: string[] = [`pa=${cleanUpi}`, `pn=${cleanPn}`];

            if (scannedQr.mc) parts.push(`mc=${encodeURIComponent(scannedQr.mc)}`);
            if (scannedQr.aid) parts.push(`aid=${encodeURIComponent(scannedQr.aid)}`);
            if (scannedQr.orgid) parts.push(`orgid=${encodeURIComponent(scannedQr.orgid)}`);
            if (scannedQr.ver) parts.push(`ver=${encodeURIComponent(scannedQr.ver)}`);
            if (scannedQr.purpose) parts.push(`purpose=${encodeURIComponent(scannedQr.purpose)}`);
            if (scannedQr.mode && scannedQr.mode !== '02' && scannedQr.mode !== '05') {
                parts.push(`mode=${encodeURIComponent(scannedQr.mode)}`);
            }
            if (!omitAmount) {
                parts.push(`am=${amount.toFixed(2)}`);
            }
            parts.push(`cu=${encodeURIComponent(scannedQr.currency || 'INR')}`);
            parts.push(`tn=${cleanTn}`);

            return {
                url: `upi://pay?${parts.join('&')}`,
                usedOriginalSignedQr: false,
                signedAmountNotPrefilled: false,
            };
        }
    }

    const cleanName = encodeURIComponent(sanitizeUpiText(name, cleanUpi.split('@')[0] || 'Payee', 50));
    const cleanNote = encodeURIComponent(sanitizeUpiText(note, 'Payment', 50));

    const params: string[] = [`pa=${cleanUpi}`, `pn=${cleanName}`];
    if (!omitAmount) {
        params.push(`am=${amount.toFixed(2)}`);
    }
    params.push('cu=INR');
    params.push(`tn=${cleanNote}`);

    return {
        url: `upi://pay?${params.join('&')}`,
        usedOriginalSignedQr: false,
        signedAmountNotPrefilled: false,
    };
};

/**
 * Constructs standard NPCI UPI payment deep link:
 * upi://pay?pa=<vpa>&pn=<name>[&am=<amount>]&cu=INR&tn=<note>
 */
export const getUpiPaymentUrl = (
    upiId: string,
    name: string,
    amount: number,
    note?: string,
    options?: BuildUpiUrlOptions
): string => {
    return buildUpiLaunchPayload(upiId, name, amount, note, options).url;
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

    const upiRegex = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z0-9]{2,64}$/;
    if (upiRegex.test(trimmed)) return 'valid';

    const upiNumberRegex = /^[0-9]{8,10}$/;
    if (upiNumberRegex.test(trimmed)) return 'valid';

    if (!trimmed.includes('@') && /^[a-zA-Z0-9.\-_]{2,64}$/.test(trimmed)) {
        return 'missing_handle';
    }

    return 'invalid';
};

export const validateUpiId = (upiId: string): boolean => {
    return getUpiValidationStatus(upiId) === 'valid';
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
 * Returns installed UPI app IDs detected on the Android device.
 */
export const getInstalledUpiAppIds = (): Exclude<UpiAppId, 'generic'>[] => {
    if (Platform.OS !== 'android' || !isNativeUpiLauncherAvailable()) {
        return [];
    }
    const ids: Exclude<UpiAppId, 'generic'>[] = [];
    for (const [id, packages] of Object.entries(UPI_PACKAGE_MAP) as [Exclude<UpiAppId, 'generic'>, string[]][]) {
        if (packages.some((pkg) => isUpiPackageInstalled(pkg))) {
            ids.push(id);
        }
    }
    return ids;
};

const resolveInstalledPackageForApp = (appId: UpiAppId): string | null => {
    if (Platform.OS !== 'android' || appId === 'generic') return null;
    const packages = UPI_PACKAGE_MAP[appId] || [];
    if (isNativeUpiLauncherAvailable()) {
        for (const pkg of packages) {
            if (isUpiPackageInstalled(pkg)) {
                return pkg;
            }
        }
    }
    return packages[0] || null;
};

const openPackageHome = async (packageName: string): Promise<boolean> => {
    if (Platform.OS !== 'android' || !packageName) return false;
    if (isNativeUpiLauncherAvailable()) {
        if (openNativeApplication(packageName)) {
            return true;
        }
    }
    try {
        await IntentLauncher.openApplication(packageName);
        return true;
    } catch {
        return false;
    }
};

/**
 * Launches a specific UPI app cleanly without sending malformed or empty `upi://pay` links.
 */
export const launchUpiAppDirect = async (appId: UpiAppId): Promise<boolean> => {
    if (Platform.OS === 'android') {
        if (appId !== 'generic') {
            const packages = UPI_PACKAGE_MAP[appId] || [];
            for (const pkg of packages) {
                if (await openPackageHome(pkg)) {
                    return true;
                }
            }
            return false;
        }

        const installedIds = getInstalledUpiAppIds();
        if (installedIds.length === 1) {
            return launchUpiAppDirect(installedIds[0]);
        }

        const candidateIds: Exclude<UpiAppId, 'generic'>[] =
            installedIds.length > 0 ? installedIds : ['gpay', 'phonepe', 'paytm', 'payzapp'];
        const labels: Record<Exclude<UpiAppId, 'generic'>, string> = {
            gpay: 'Google Pay',
            phonepe: 'PhonePe',
            paytm: 'Paytm',
            payzapp: 'PayZapp',
            bhim: 'BHIM',
        };

        return new Promise<boolean>((resolve) => {
            Alert.alert(
                'Choose UPI App',
                'Select which UPI app you want to open to pay or scan a QR code:',
                [
                    ...candidateIds.slice(0, 4).map((id) => ({
                        text: labels[id],
                        onPress: () => {
                            launchUpiAppDirect(id).then(resolve).catch(() => resolve(false));
                        },
                    })),
                    { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
                ]
            );
        });
    }

    const iosSchemes: Record<UpiAppId, string> = {
        gpay: 'tez://',
        phonepe: 'phonepe://',
        paytm: 'paytmmp://',
        payzapp: 'payzapp://',
        bhim: 'bhim://',
        generic: 'upi://pay',
    };
    const scheme = iosSchemes[appId] || 'upi://pay';
    try {
        await Linking.openURL(scheme);
        return true;
    } catch {
        return false;
    }
};

const mapNativeStatus = (nativeStatus?: string): UpiResultStatus => {
    switch (nativeStatus) {
        case 'SUCCESS':
            return 'SUCCESS';
        case 'FAILURE':
            return 'FAILURE';
        case 'SUBMITTED':
            return 'SUBMITTED';
        case 'CANCELLED':
        case 'SUPERSEDED':
            return 'CANCELLED';
        case 'OK':
            return 'OK';
        case 'APP_NOT_FOUND':
            return 'UNSUPPORTED';
        case 'ERROR':
        case 'NO_ACTIVITY':
            return 'ERROR';
        default:
            return 'OPENED_UNKNOWN';
    }
};

/**
 * Launches a pre-built UPI URI using Android startActivityForResult (no FLAG_ACTIVITY_NEW_TASK),
 * optionally targeting a specific UPI package such as Google Pay or PayZapp directly.
 */
export const launchUpiUriWithFallback = async (
    upiUrl: string,
    targetApp: UpiAppId = 'generic'
): Promise<UpiExecutionResult> => {
    if (!upiUrl || !upiUrl.trim()) {
        return { launched: false, status: 'ERROR' };
    }

    if (Platform.OS === 'android') {
        if (isNativeUpiLauncherAvailable()) {
            const targetPkg = targetApp !== 'generic' ? resolveInstalledPackageForApp(targetApp) : null;
            if (targetPkg && isUpiPackageInstalled(targetPkg)) {
                const targeted = await launchNativeUpiIntent(upiUrl, targetPkg);
                if (targeted?.launched) {
                    return {
                        launched: true,
                        status: mapNativeStatus(targeted.status),
                        response: targeted.response,
                    };
                }
            }

            const genericRes = await launchNativeUpiIntent(upiUrl, null);
            if (genericRes?.launched) {
                return {
                    launched: true,
                    status: mapNativeStatus(genericRes.status),
                    response: genericRes.response,
                };
            }
            if (genericRes?.status === 'APP_NOT_FOUND') {
                return { launched: false, status: 'UNSUPPORTED' };
            }
        }

        try {
            const queryPart = upiUrl.includes('?') ? upiUrl.slice(upiUrl.indexOf('?') + 1) : '';
            if (targetApp !== 'generic' && queryPart) {
                const schemeUrlMap: Partial<Record<Exclude<UpiAppId, 'generic'>, string>> = {
                    gpay: `tez://upi/pay?${queryPart}`,
                    phonepe: `phonepe://pay?${queryPart}`,
                    paytm: `paytmmp://pay?${queryPart}`,
                };
                const appUrl = schemeUrlMap[targetApp];
                if (appUrl) {
                    try {
                        await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: appUrl });
                        return { launched: true, status: 'OPENED_UNKNOWN' };
                    } catch {
                        // Fall through to generic upi:// chooser
                    }
                }
            }

            const res = await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
                data: upiUrl,
            });
            const rawResponse = (res.extra as Record<string, any> | undefined)?.response;
            return {
                launched: true,
                status: res.resultCode === IntentLauncher.ResultCode.Success ? 'OK' : 'CANCELLED',
                response: typeof rawResponse === 'string' ? rawResponse : null,
            };
        } catch {
            // Fall through to Linking.openURL
        }
    }

    try {
        await Linking.openURL(upiUrl);
        return { launched: true, status: 'OPENED_UNKNOWN' };
    } catch {
        return { launched: false, status: 'UNSUPPORTED' };
    }
};

/**
 * Initiates a UPI payment with proper merchant vs P2P URI formatting and native intent launching.
 */
export const executeUpiPayment = async (params: {
    upiId: string;
    name: string;
    amount: number;
    note?: string;
    targetApp?: UpiAppId;
    omitAmount?: boolean;
    scannedQr?: ParsedUpiData | null;
}): Promise<UpiExecutionResult> => {
    const payload = buildUpiLaunchPayload(
        params.upiId,
        params.name,
        params.amount,
        params.note,
        { omitAmount: params.omitAmount, scannedQr: params.scannedQr }
    );

    const execRes = await launchUpiUriWithFallback(payload.url, params.targetApp || 'generic');
    return {
        ...execRes,
        usedOriginalSignedQr: payload.usedOriginalSignedQr,
        signedAmountNotPrefilled: payload.signedAmountNotPrefilled,
    };
};

/**
 * Backward-compatible wrapper returning boolean whether the UPI intent launched.
 */
export const launchUpiPaymentWithApp = async (
    upiId: string,
    name: string,
    amount: number,
    note?: string,
    targetApp: UpiAppId = 'generic',
    options?: BuildUpiUrlOptions
): Promise<boolean> => {
    const res = await executeUpiPayment({
        upiId,
        name,
        amount,
        note,
        targetApp,
        omitAmount: options?.omitAmount,
        scannedQr: options?.scannedQr,
    });
    return res.launched;
};

/**
 * Reusable recovery alert shown when Google Pay, PayZapp, or another UPI app returns FAILURE
 * (commonly caused by NPCI P2P risk policies blocking pre-filled amounts for personal VPAs).
 */
export const handleUpiFailureRecovery = async (params: {
    upiId: string;
    payeeName: string;
    amount: number;
    note?: string;
    targetApp?: UpiAppId;
    onBeforeRetryWithoutAmount?: () => Promise<void> | void;
}): Promise<void> => {
    const cleanUpi = (params.upiId || '').trim();
    if (cleanUpi) {
        try {
            await Clipboard.setStringAsync(cleanUpi);
        } catch {
            // Ignore clipboard errors
        }
    }

    Alert.alert(
        'UPI Payment Declined / Error',
        `Google Pay & PayZapp sometimes block pre-filled amounts when sending to personal UPI IDs (security/limit policy).\n\nUPI ID (${cleanUpi || 'copied'}) has been copied. Try opening without a preset amount, then enter ₹${(params.amount || 0).toFixed(2)} inside the app.`,
        [
            {
                text: 'Retry Without Amount',
                onPress: async () => {
                    try {
                        await params.onBeforeRetryWithoutAmount?.();
                        await executeUpiPayment({
                            upiId: cleanUpi,
                            name: params.payeeName,
                            amount: 0,
                            note: params.note,
                            targetApp: params.targetApp || 'generic',
                            omitAmount: true,
                        });
                    } catch {
                        // Ignore
                    }
                },
            },
            {
                text: 'Open App Manually',
                onPress: async () => {
                    await launchUpiAppDirect(params.targetApp || 'generic');
                },
            },
            { text: 'Cancel', style: 'cancel' },
        ]
    );
};
