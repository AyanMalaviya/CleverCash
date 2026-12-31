import { Alert } from 'react-native';

const mockCheckForUpdateAsync = jest.fn();
const mockFetchUpdateAsync = jest.fn();
const mockReloadAsync = jest.fn();

jest.mock('expo-updates', () => ({
    isEnabled: true,
    channel: 'preview',
    updateId: 'embedded-id',
    runtimeVersion: '1.2.1',
    checkForUpdateAsync: (...args: unknown[]) => mockCheckForUpdateAsync(...args),
    fetchUpdateAsync: (...args: unknown[]) => mockFetchUpdateAsync(...args),
    reloadAsync: (...args: unknown[]) => mockReloadAsync(...args),
}));

jest.mock('expo-application', () => ({
    nativeApplicationVersion: '1.2.1',
    nativeBuildVersion: '16',
}));

const loadService = () => {
    let mod: typeof import('../../src/services/UpdateService');
    jest.isolateModules(() => {
        mod = require('../../src/services/UpdateService');
    });
    return mod!;
};

describe('UpdateService', () => {
    const originalDev = (global as any).__DEV__;
    const originalFetch = global.fetch;
    let alertSpy: jest.SpyInstance;
    let warnSpy: jest.SpyInstance;

    beforeEach(() => {
        jest.clearAllMocks();
        (global as any).__DEV__ = false;
        alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
        warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        global.fetch = jest.fn(async () => ({
            ok: true,
            json: async () => ({
                latestVersion: '1.2.1',
                downloadUrl: 'https://clevercash.online/download',
                releaseNotes: 'Test notes',
            }),
        })) as any;
    });

    afterEach(() => {
        (global as any).__DEV__ = originalDev;
        global.fetch = originalFetch;
        alertSpy.mockRestore();
        warnSpy.mockRestore();
    });

    it('compares semantic versions properly', () => {
        const { isNewerVersion } = loadService();
        expect(isNewerVersion('1.2.1', '1.2.0')).toBe(true);
        expect(isNewerVersion('1.2.1', '1.2.1')).toBe(false);
        expect(isNewerVersion('1.1.9', '1.2.1')).toBe(false);
    });

    it('deduplicates concurrent checkOTAUpdate calls', async () => {
        let resolveCheck: (val: { isAvailable: boolean }) => void;
        mockCheckForUpdateAsync.mockImplementation(
            () => new Promise((resolve) => { resolveCheck = resolve; })
        );

        const { checkOTAUpdate } = loadService();
        const p1 = checkOTAUpdate(false);
        const p2 = checkOTAUpdate(false);
        resolveCheck!({ isAvailable: false });

        const [r1, r2] = await Promise.all([p1, p2]);
        expect(mockCheckForUpdateAsync).toHaveBeenCalledTimes(1);
        expect(r1.available).toBe(false);
        expect(r2.available).toBe(false);
    });

    it('surfaces OTA check errors on manual check instead of falsely reporting up to date', async () => {
        mockCheckForUpdateAsync.mockRejectedValue(new Error('Runtime version mismatch'));

        const { checkAppUpdate } = loadService();
        await checkAppUpdate(true);

        expect(alertSpy).toHaveBeenCalledWith(
            'Update Check Failed',
            expect.stringContaining('Runtime version mismatch')
        );
    });

    it('still prompts for full APK update when remote version is newer even if OTA check errors', async () => {
        mockCheckForUpdateAsync.mockRejectedValue(new Error('OTA offline'));
        global.fetch = jest.fn(async () => ({
            ok: true,
            json: async () => ({
                latestVersion: '1.2.2',
                downloadUrl: 'https://clevercash.online/download',
                releaseNotes: 'APK update',
            }),
        })) as any;

        const { checkAppUpdate } = loadService();
        const res = await checkAppUpdate(true);

        expect(res.updateAvailable).toBe(true);
        expect(res.isOTA).toBe(false);
        expect(alertSpy).toHaveBeenCalledWith(
            'Update Available! (v1.2.2) 🚀',
            expect.stringContaining('APK update'),
            expect.any(Array)
        );
    });

    it('prompts Restart Now without re-fetching when OTA update is already downloaded', async () => {
        mockCheckForUpdateAsync.mockResolvedValue({ isAvailable: true });
        mockFetchUpdateAsync.mockResolvedValue({ isNew: true });

        const { checkOTAUpdate } = loadService();
        const first = await checkOTAUpdate(false);
        expect(first.downloaded).toBe(true);
        expect(mockFetchUpdateAsync).toHaveBeenCalledTimes(1);

        alertSpy.mockClear();
        const second = await checkOTAUpdate(true);
        expect(second.downloaded).toBe(true);
        expect(mockFetchUpdateAsync).toHaveBeenCalledTimes(1);
        expect(alertSpy).toHaveBeenCalledWith(
            'Update Ready to Apply! 🚀',
            expect.any(String),
            expect.any(Array)
        );
    });
});
