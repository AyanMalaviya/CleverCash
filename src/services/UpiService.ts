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
    '@ibl',
    '@axl',
    '@upi',
];

export const UPI_APPS: UpiAppOption[] = [
    { id: 'generic', name: 'Any UPI', icon: 'lightning-bolt' },
    { id: 'gpay', name: 'Google Pay', icon: 'google', packageName: 'com.google.android.apps.nbu.paisa.user' },
    { id: 'phonepe', name: 'PhonePe', icon: 'cellphone-wireless', packageName: 'com.phonepe.app' },
    { id: 'paytm', name: 'Paytm', icon: 'wallet-outline', packageName: 'net.one97.paytm' },
    { id: 'payzapp', name: 'PayZapp', icon: 'bank', packageName: 'com.hdfcbank.payzapp' },
    { id: 'bhim', name: 'BHIM', icon: 'shield-check-outline', packageName: 'in.org.npci.upiapp' },
];

export interface BuildUpiUrlOptions {
    omitAmount?: boolean;
    /**
     * When true, includes `am=` even on unsigned P2P intent URIs.
     * Defaults to false so GPay, PayZapp, PhonePe, Paytm, and BHIM do not reject
     * unsigned P2P intent amounts under NPCI risk rules. Signed merchant QRs
     * (`scannedQr.hasSignature`) always preserve their verified payload verbatim.
     */
    prefillUnsignedAmount?: boolean;
    scannedQr?: ParsedUpiData | null;
}

export interface UpiLaunchPayload {
    url: string;
    usedOriginalSignedQr: boolean;
    signedAmountNotPrefilled: boolean;
    omittedUnsignedAmount: boolean;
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
    omittedUnsignedAmount?: boolean;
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

const isLikelyUpiIntentScheme = (lower: string): boolean =>
    lower.startsWith('upi://pay') ||
    lower.startsWith('tez://upi/pay') ||
    lower.startsWith('gpay://upi/pay') ||
    lower.startsWith('phonepe://pay') ||
    lower.startsWith('paytmmp://pay') ||
    lower.startsWith('payzapp://pay') ||
    lower.startsWith('bhim://pay');

const normalizeSignedUpiUriScheme = (trimmed: string, queryString: string): string => {
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('upi://pay')) {
        return `upi://pay${trimmed.slice('upi://pay'.length)}`;
    }
    if (lower.startsWith('upi://')) {
        return `upi://${trimmed.slice('upi://'.length)}`;
    }
    return `upi://pay?${queryString}`;
};

/**
 * Parses any QR code data (BharatPe, Paytm, PhonePe, GPay Business, standard NPCI QR, or plain VPA).
 * Preserves merchant metadata & Base64 signatures intact without turning '+' into spaces,
 * while normalizing uppercase URI schemes (e.g. `UPI://PAY?...`) so Android intent filters match cleanly.
 */
export const parseUpiQrCode = (qrData: string): ParsedUpiData | null => {
    if (!qrData) return null;
    const trimmed = qrData.trim();
    const lower = trimmed.toLowerCase();

    if (isLikelyUpiIntentScheme(lower) || lower.includes('pa=')) {
        const qIdx = trimmed.indexOf('?');
        const queryString = qIdx !== -1 ? trimmed.slice(qIdx + 1) : trimmed;
        const rawMap = extractRawQueryParams(queryString);

        if (rawMap.pa) {
            const pa = safeDecodeParam(rawMap.pa, false).trim().replace(/\s+/g, '');
            // Guard against non-UPI web URLs that happen to contain `?pa=foo`
            if (!isLikelyUpiIntentScheme(lower) && !pa.includes('@')) {
                return null;
            }
            if (!pa) return null;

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

            const normalizedRaw = normalizeSignedUpiUriScheme(trimmed, queryString);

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

    if (
        trimmed.includes('@') &&
        !trimmed.includes(' ') &&
        !trimmed.includes('/') &&
        trimmed.length < 100 &&
        /^[a-zA-Z0-9.\-_]{1,256}@[a-zA-Z0-9]{2,64}$/.test(trimmed)
    ) {
        return {
            upiId: trimmed,
            raw: trimmed,
        };
    }

    return null;
};

/**
 * Constructs an NPCI-compliant UPI payment deep link.
 * - Preserves cryptographically signed merchant QRs verbatim so GPay, PhonePe, Paytm, PayZapp & BHIM signature checks pass.
 * - Never sends unsigned merchant verification tags (`aid`, `orgid`, `ver`, `purpose`, `mode`, `tr`) without `sign=`,
 *   preventing PSP tampering/signature rejections when static or edited QRs are launched.
 * - By default (`prefillUnsignedAmount !== true`), omits `am=` on unsigned P2P links so personal VPA payments
 *   never get rejected on PIN submission due to NPCI P2P intent amount limits.
 * - Keeps '@' unencoded in `pa` and uses `%20` (via `encodeURIComponent`) for `pn`/`tn`.
 */
export const buildUpiLaunchPayload = (
    upiId: string,
    name: string,
    amount: number,
    note?: string,
    options?: BuildUpiUrlOptions
): UpiLaunchPayload => {
    const cleanUpi = (upiId || '').replace(/\s+/g, '');
    const validAmount = typeof amount === 'number' && !isNaN(amount) && amount > 0 ? amount : 0;
    const requestedAmount = validAmount > 0 && !options?.omitAmount;
    const prefillUnsignedAmount = Boolean(options?.prefillUnsignedAmount) && requestedAmount;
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
                requestedAmount &&
                Math.abs(scannedQr.amount - validAmount) < 0.01;
            const qrHadNoFixedAmount = scannedQr.amount === undefined;

            if (sameAmount || qrHadNoFixedAmount) {
                return {
                    url: scannedQr.raw,
                    usedOriginalSignedQr: true,
                    signedAmountNotPrefilled: qrHadNoFixedAmount && requestedAmount,
                    omittedUnsignedAmount: false,
                };
            }
        }

        // For unsigned merchant QRs (or fixed-amount signed QRs whose amount was overridden),
        // never emit unverified aid/orgid/ver/purpose/mode/tr without a matching cryptographic sign=.
        // Retain a valid 4-digit P2M MCC (mc !== '0000') only when present.
        const cleanMc = scannedQr.mc && /^\d{4}$/.test(scannedQr.mc) && scannedQr.mc !== '0000'
            ? scannedQr.mc
            : undefined;
        if (cleanMc) {
            const cleanPn = encodeURIComponent(sanitizeUpiText(name || scannedQr.name, 'Merchant', 40));
            const cleanTn = encodeURIComponent(sanitizeUpiText(note || scannedQr.note, 'Payment', 40));
            const parts: string[] = [`pa=${cleanUpi}`, `pn=${cleanPn}`, `mc=${encodeURIComponent(cleanMc)}`];
            if (prefillUnsignedAmount) {
                parts.push(`am=${validAmount.toFixed(2)}`);
            }
            parts.push(`cu=${encodeURIComponent(scannedQr.currency || 'INR')}`);
            parts.push(`tn=${cleanTn}`);

            return {
                url: `upi://pay?${parts.join('&')}`,
                usedOriginalSignedQr: false,
                signedAmountNotPrefilled: false,
                omittedUnsignedAmount: requestedAmount && !prefillUnsignedAmount,
            };
        }
    }

    const cleanName = encodeURIComponent(sanitizeUpiText(name, cleanUpi.split('@')[0] || 'Payee', 40));
    const cleanNote = encodeURIComponent(sanitizeUpiText(note, 'Payment', 40));

    const params: string[] = [`pa=${cleanUpi}`, `pn=${cleanName}`];
    if (prefillUnsignedAmount) {
        params.push(`am=${validAmount.toFixed(2)}`);
    }
    params.push('cu=INR');
    params.push(`tn=${cleanNote}`);

    return {
        url: `upi://pay?${params.join('&')}`,
        usedOriginalSignedQr: false,
        signedAmountNotPrefilled: false,
        omittedUnsignedAmount: requestedAmount && !prefillUnsignedAmount,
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
    const normalized = (nativeStatus || '').trim().toUpperCase();
    if (!normalized) return 'OPENED_UNKNOWN';
    if (normalized === 'SUCCESS' || normalized === 'COMPLETED' || normalized === 'APPROVED') {
        return 'SUCCESS';
    }
    if (
        normalized === 'FAILURE' ||
        normalized.includes('FAIL') ||
        normalized.includes('DECLIN') ||
        normalized.includes('REJECT') ||
        normalized.includes('DENIED') ||
        normalized.includes('EXCEED') ||
        normalized.includes('BLOCK') ||
        normalized === 'INVALID' ||
        normalized === 'TIMEOUT' ||
        normalized === 'EXPIRED'
    ) {
        return 'FAILURE';
    }
    if (normalized === 'SUBMITTED' || normalized.includes('PEND') || normalized.includes('PROCESS')) {
        return 'SUBMITTED';
    }
    if (normalized === 'CANCELLED' || normalized === 'SUPERSEDED' || normalized.includes('CANCEL')) {
        return 'CANCELLED';
    }
    if (normalized === 'OK') return 'OK';
    if (normalized === 'APP_NOT_FOUND') return 'UNSUPPORTED';
    if (normalized === 'ERROR' || normalized === 'NO_ACTIVITY') return 'ERROR';
    return 'OPENED_UNKNOWN';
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
    prefillUnsignedAmount?: boolean;
    scannedQr?: ParsedUpiData | null;
}): Promise<UpiExecutionResult> => {
    const cleanUpi = (params.upiId || '').replace(/\s+/g, '');

    // Numeric UPI numbers (8-10 digits without @handle) fail Android `upi://pay?pa=...` intent parsers
    // in PayZapp/BHIM/GPay; copy to clipboard and launch the app cleanly for in-app search instead.
    if (cleanUpi && !cleanUpi.includes('@') && /^[0-9]{8,10}$/.test(cleanUpi)) {
        try {
            await Clipboard.setStringAsync(cleanUpi);
        } catch {
            // Ignore clipboard errors
        }
        const opened = await launchUpiAppDirect(params.targetApp || 'generic');
        return {
            launched: opened,
            status: opened ? 'OPENED_UNKNOWN' : 'UNSUPPORTED',
            omittedUnsignedAmount: true,
        };
    }

    const payload = buildUpiLaunchPayload(
        cleanUpi,
        params.name,
        params.amount,
        params.note,
        {
            omitAmount: params.omitAmount,
            prefillUnsignedAmount: params.prefillUnsignedAmount,
            scannedQr: params.scannedQr,
        }
    );

    const execRes = await launchUpiUriWithFallback(payload.url, params.targetApp || 'generic');
    return {
        ...execRes,
        usedOriginalSignedQr: payload.usedOriginalSignedQr,
        signedAmountNotPrefilled: payload.signedAmountNotPrefilled,
        omittedUnsignedAmount: payload.omittedUnsignedAmount,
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
        prefillUnsignedAmount: options?.prefillUnsignedAmount,
        scannedQr: options?.scannedQr,
    });
    return res.launched;
};

/**
 * Reusable recovery alert shown when Google Pay, PayZapp, or another UPI app returns FAILURE.
 * - If pre-filled `am=` caused an NPCI P2P policy block, offers 1-tap retry without amount.
 * - If amount was already omitted, guides the user on bank/24h limits and offers manual launch.
 */
export const handleUpiFailureRecovery = async (params: {
    upiId: string;
    payeeName: string;
    amount: number;
    note?: string;
    targetApp?: UpiAppId;
    alreadyOmittedAmount?: boolean;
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

    if (params.alreadyOmittedAmount) {
        Alert.alert(
            'UPI Payment Not Completed',
            `Your UPI app reported a decline or bank/daily limit check (common causes: ₹1L daily cap, 20-txn limit, or ₹5,000 24h limit on a new SIM/account).\n\nUPI ID (${cleanUpi || 'copied'}) has been copied so you can pay inside your preferred app or try another bank account.`,
            [
                {
                    text: 'Open App Manually',
                    onPress: async () => {
                        await launchUpiAppDirect(params.targetApp || 'generic');
                    },
                },
                { text: 'OK', style: 'cancel' },
            ]
        );
        return;
    }

    Alert.alert(
        'UPI Payment Declined / Error',
        `Google Pay, PayZapp, and PhonePe sometimes block pre-filled amounts when sending to personal UPI IDs under NPCI P2P risk policy.\n\nUPI ID (${cleanUpi || 'copied'}) has been copied. Retry without a preset amount, then enter ₹${(params.amount || 0).toFixed(2)} inside the app.`,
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
