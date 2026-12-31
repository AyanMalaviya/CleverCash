import { Alert, Linking, Platform } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {
    UPI_APPS,
    UPI_PACKAGE_MAP,
    parseUpiQrCode,
    buildUpiLaunchPayload,
    executeUpiPayment,
    handleUpiFailureRecovery,
    getUpiValidationStatus,
} from '../../src/services/UpiService';
import { buildUpiQrString } from '../../src/services/LocalSplitService';
import * as NativeLauncher from '../../modules/upi-launcher';

jest.mock('expo-clipboard', () => ({
    setStringAsync: jest.fn(async () => {}),
}));

jest.mock('expo-intent-launcher', () => ({
    openApplication: jest.fn(async () => {}),
    startActivityAsync: jest.fn(async () => ({ resultCode: 0 })),
    ResultCode: { Success: -1, Canceled: 0 },
}));

jest.mock('../../modules/upi-launcher', () => ({
    isNativeUpiLauncherAvailable: jest.fn(() => true),
    isUpiPackageInstalled: jest.fn(() => true),
    openNativeApplication: jest.fn(() => true),
    launchNativeUpiIntent: jest.fn(async () => ({
        launched: true,
        resultCode: -1,
        status: 'SUCCESS',
        response: 'Status=SUCCESS',
    })),
}));

describe('UpiService — NPCI & PSP Anti-Rejection Protocol Audit', () => {
    const originalPlatformOs = Platform.OS;

    beforeEach(() => {
        jest.clearAllMocks();
        Platform.OS = 'android';
        (NativeLauncher.isNativeUpiLauncherAvailable as jest.Mock).mockReturnValue(true);
        (NativeLauncher.isUpiPackageInstalled as jest.Mock).mockReturnValue(true);
        (NativeLauncher.launchNativeUpiIntent as jest.Mock).mockResolvedValue({
            launched: true,
            resultCode: -1,
            status: 'SUCCESS',
            response: 'Status=SUCCESS',
        });
    });

    afterAll(() => {
        Platform.OS = originalPlatformOs;
    });

    it('includes all major Indian UPI apps including BHIM and legacy/current PayZapp packages', () => {
        const ids = UPI_APPS.map((a) => a.id);
        expect(ids).toEqual(['generic', 'gpay', 'phonepe', 'paytm', 'payzapp', 'bhim']);
        expect(UPI_PACKAGE_MAP.gpay).toContain('com.google.android.apps.nbu.paisa.user');
        expect(UPI_PACKAGE_MAP.phonepe).toContain('com.phonepe.app');
        expect(UPI_PACKAGE_MAP.paytm).toContain('net.one97.paytm');
        expect(UPI_PACKAGE_MAP.payzapp).toEqual(
            expect.arrayContaining(['com.hdfcbank.payzapp', 'com.enstage.wibmo.hdfc'])
        );
        expect(UPI_PACKAGE_MAP.bhim).toContain('in.org.npci.upiapp');
    });

    it('normalizes uppercase UPI://PAY scheme while preserving Base64 +/= signatures untouched', () => {
        const qr = 'UPI://PAY?pa=merchant@okaxis&pn=Coffee+House&mc=5812&tr=TXN123&mode=02&orgid=159002&sign=abc+def/ghi==';
        const parsed = parseUpiQrCode(qr);

        expect(parsed).not.toBeNull();
        expect(parsed?.upiId).toBe('merchant@okaxis');
        expect(parsed?.name).toBe('Coffee House');
        expect(parsed?.hasSignature).toBe(true);
        expect(parsed?.sign).toBe('abc+def/ghi==');
        expect(parsed?.raw.startsWith('upi://pay?')).toBe(true);
        expect(parsed?.raw).toContain('sign=abc+def/ghi==');
    });

    it('rejects random non-UPI HTTP URLs that happen to include a pa query param', () => {
        expect(parseUpiQrCode('https://example.com/page?pa=not_a_vpa')).toBeNull();
        expect(parseUpiQrCode('friend@okhdfcbank')?.upiId).toBe('friend@okhdfcbank');
    });

    it('preserves signed merchant QRs verbatim for both open and matching-amount scans', () => {
        const openSignedQr = parseUpiQrCode(
            'upi://pay?pa=store@paytm&pn=SuperMart&mc=5411&orgid=159002&ver=01&mode=02&sign=SIG+123=='
        );
        const resOpen = buildUpiLaunchPayload('store@paytm', 'SuperMart', 350, 'Groceries', {
            scannedQr: openSignedQr,
        });

        expect(resOpen.usedOriginalSignedQr).toBe(true);
        expect(resOpen.signedAmountNotPrefilled).toBe(true);
        expect(resOpen.omittedUnsignedAmount).toBe(false);
        expect(resOpen.url).toBe(openSignedQr?.raw);

        const fixedSignedQr = parseUpiQrCode(
            'upi://pay?pa=store@paytm&pn=SuperMart&am=499.00&cu=INR&tr=ORD99&mc=5411&sign=SIGFIXED=='
        );
        const resFixedSame = buildUpiLaunchPayload('store@paytm', 'SuperMart', 499, 'Order', {
            scannedQr: fixedSignedQr,
        });
        expect(resFixedSame.usedOriginalSignedQr).toBe(true);
        expect(resFixedSame.url).toBe(fixedSignedQr?.raw);
    });

    it('never emits unverified aid/orgid/ver/purpose/mode/tr tags when a fixed signed QR amount is edited or unsigned static QR is used', () => {
        const fixedSignedQr = parseUpiQrCode(
            'upi://pay?pa=store@paytm&pn=SuperMart&am=499.00&cu=INR&tr=ORD99&aid=AID1&orgid=159002&ver=01&purpose=00&mode=02&mc=5411&sign=SIGFIXED=='
        );

        // User changed amount from 499 to 750 -> sign= becomes invalid, so unsigned merchant verification tags MUST be stripped
        const editedRes = buildUpiLaunchPayload('store@paytm', 'SuperMart', 750, 'Order', {
            scannedQr: fixedSignedQr,
            prefillUnsignedAmount: true,
        });

        expect(editedRes.usedOriginalSignedQr).toBe(false);
        expect(editedRes.url).not.toContain('sign=');
        expect(editedRes.url).not.toContain('aid=');
        expect(editedRes.url).not.toContain('orgid=');
        expect(editedRes.url).not.toContain('ver=');
        expect(editedRes.url).not.toContain('purpose=');
        expect(editedRes.url).not.toContain('mode=');
        expect(editedRes.url).not.toContain('tr=');
        expect(editedRes.url).toContain('mc=5411');
        expect(editedRes.url).toContain('am=750.00');
    });

    it('defaults unsigned personal P2P UPI links to Safe Mode (omits am=) to prevent GPay/PayZapp/PhonePe rejections', () => {
        const payload = buildUpiLaunchPayload('friend@okhdfcbank', 'Rohan Patel', 500, 'Dinner Split');

        expect(payload.omittedUnsignedAmount).toBe(true);
        expect(payload.url).toBe('upi://pay?pa=friend@okhdfcbank&pn=Rohan%20Patel&cu=INR&tn=Dinner%20Split');
        expect(payload.url).not.toContain('am=');
        expect(payload.url).not.toContain('+');

        // Opt-in pre-fill explicitly adds formatted 2-decimal am= and keeps %20 encoding
        const prefilled = buildUpiLaunchPayload('friend@okhdfcbank', 'Rohan Patel', 500, 'Dinner Split', {
            prefillUnsignedAmount: true,
        });
        expect(prefilled.omittedUnsignedAmount).toBe(false);
        expect(prefilled.url).toBe('upi://pay?pa=friend@okhdfcbank&pn=Rohan%20Patel&am=500.00&cu=INR&tn=Dinner%20Split');
    });

    it('handles bare 10-digit numeric UPI numbers without firing broken Intent VPA links', async () => {
        const res = await executeUpiPayment({
            upiId: '9876543210',
            name: 'Amit',
            amount: 250,
            targetApp: 'gpay',
        });

        expect(Clipboard.setStringAsync).toHaveBeenCalledWith('9876543210');
        expect(NativeLauncher.openNativeApplication).toHaveBeenCalledWith('com.google.android.apps.nbu.paisa.user');
        expect(NativeLauncher.launchNativeUpiIntent).not.toHaveBeenCalled();
        expect(res.launched).toBe(true);
        expect(res.omittedUnsignedAmount).toBe(true);
    });

    it('maps native DECLINED and REJECTED PSP responses accurately to FAILURE', async () => {
        (NativeLauncher.launchNativeUpiIntent as jest.Mock).mockResolvedValueOnce({
            launched: true,
            resultCode: -1,
            status: 'DECLINED',
            response: 'Status=DECLINED&responseCode=Z9',
        });

        const res = await executeUpiPayment({
            upiId: 'friend@ybl',
            name: 'Vikram',
            amount: 1000,
            targetApp: 'phonepe',
            prefillUnsignedAmount: true,
        });

        expect(res.status).toBe('FAILURE');
    });

    it('shows non-looping bank limit guidance in handleUpiFailureRecovery when amount was already omitted', async () => {
        const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

        await handleUpiFailureRecovery({
            upiId: 'friend@okicici',
            payeeName: 'Neha',
            amount: 500,
            alreadyOmittedAmount: true,
        });

        expect(alertSpy).toHaveBeenCalledWith(
            'UPI Payment Not Completed',
            expect.stringContaining('₹1L daily cap'),
            expect.arrayContaining([
                expect.objectContaining({ text: 'Open App Manually' }),
                expect.objectContaining({ text: 'OK' }),
            ])
        );
        alertSpy.mockRestore();
    });

    it('validates VPAs cleanly and sanitizes displayed QR code payloads', () => {
        expect(getUpiValidationStatus('riya@okhdfcbank')).toBe('valid');
        expect(getUpiValidationStatus('riya')).toBe('missing_handle');
        expect(getUpiValidationStatus('riya sharma@upi')).toBe('invalid');

        const qrString = buildUpiQrString('  riya@okhdfcbank ', 450, 'Riya (Trip): 1', ' Goa & Fun! ');
        expect(qrString).toBe('upi://pay?pa=riya@okhdfcbank&pn=Riya%20Trip%201&am=450.00&cu=INR&tn=Goa%20Fun');
    });

    it('falls back cleanly to custom iOS scheme when opening app directly on iOS', async () => {
        Platform.OS = 'ios';
        const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValueOnce(true);

        const res = await executeUpiPayment({
            upiId: '9876543210',
            name: 'Amit',
            amount: 250,
            targetApp: 'gpay',
        });

        expect(openUrlSpy).toHaveBeenCalledWith('tez://');
        expect(res.launched).toBe(true);
        openUrlSpy.mockRestore();
    });
});
