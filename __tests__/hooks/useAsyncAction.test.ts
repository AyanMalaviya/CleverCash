import { act, renderHook } from '@testing-library/react-native';
import { Platform, ToastAndroid } from 'react-native';
import { useAsyncAction, useKeyedAsyncAction } from '../../src/hooks/useAsyncAction';
import {
    FeedbackToastPayload,
    showActionFeedback,
    subscribeToFeedbackToasts,
} from '../../src/services/FeedbackToastService';

describe('FeedbackToastService & useAsyncAction double-tap guards', () => {
    const originalPlatformOs = Platform.OS;

    afterEach(() => {
        Object.defineProperty(Platform, 'OS', {
            configurable: true,
            value: originalPlatformOs,
        });
        jest.restoreAllMocks();
    });

    it('notifies subscribers on non-Android platforms and throttles rapid identical messages', () => {
        Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
        let now = 10_000;
        jest.spyOn(Date, 'now').mockImplementation(() => now);

        const received: FeedbackToastPayload[] = [];
        const unsubscribe = subscribeToFeedbackToasts((payload) => {
            if (payload) received.push(payload);
        });

        showActionFeedback('Saving transaction...');
        showActionFeedback('Saving transaction...');
        expect(received.map((p) => p.message)).toEqual(['Saving transaction...']);

        // Different message bypasses same-message throttle
        showActionFeedback('Checking updates...');
        expect(received.map((p) => p.message)).toEqual([
            'Saving transaction...',
            'Checking updates...',
        ]);

        // After throttle window passes, identical message emits again
        now += 1500;
        showActionFeedback('Checking updates...');
        expect(received.map((p) => p.message)).toEqual([
            'Saving transaction...',
            'Checking updates...',
            'Checking updates...',
        ]);

        unsubscribe();
    });

    it('uses ToastAndroid.show on Android', () => {
        Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
        let now = 20_000;
        jest.spyOn(Date, 'now').mockImplementation(() => now);
        const toastSpy = jest.spyOn(ToastAndroid, 'show').mockImplementation(jest.fn());

        showActionFeedback('Android unique status...');
        expect(toastSpy).toHaveBeenCalledWith('Android unique status...', ToastAndroid.SHORT);
    });

    it('blocks synchronous double-taps in useAsyncAction and emits busy feedback', async () => {
        Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
        let now = 30_000;
        jest.spyOn(Date, 'now').mockImplementation(() => now);

        const received: string[] = [];
        const unsubscribe = subscribeToFeedbackToasts((payload) => {
            if (payload) received.push(payload.message);
        });

        let resolveFirst!: (val: string) => void;
        const firstPromise = new Promise<string>((res) => {
            resolveFirst = res;
        });

        const work = jest.fn().mockImplementationOnce(() => firstPromise);

        const { result } = await renderHook(() =>
            useAsyncAction({ busyMessage: 'Please wait, saving expense...' })
        );

        let callA!: Promise<{ executed: boolean; result?: string }>;
        let callB!: Promise<{ executed: boolean; result?: string }>;

        await act(async () => {
            callA = result.current.run(work);
            callB = result.current.run(work);
        });

        expect(work).toHaveBeenCalledTimes(1);
        expect(result.current.isRunning).toBe(true);
        expect(await callB).toEqual({ executed: false });
        expect(received).toContain('Please wait, saving expense...');

        await act(async () => {
            resolveFirst('ok');
            expect(await callA).toEqual({ executed: true, result: 'ok' });
        });

        expect(result.current.isRunning).toBe(false);
        unsubscribe();
    });

    it('releases lock after rejection so retry succeeds', async () => {
        const { result } = await renderHook(() => useAsyncAction('Saving...'));

        await act(async () => {
            await expect(
                result.current.run(async () => {
                    throw new Error('boom');
                })
            ).rejects.toThrow('boom');
        });

        expect(result.current.isRunning).toBe(false);

        let retryOutcome: { executed: boolean; result?: number } | undefined;
        await act(async () => {
            retryOutcome = await result.current.run(async () => 42);
        });

        expect(retryOutcome).toEqual({ executed: true, result: 42 });
    });

    it('tracks independent per-key locks in useKeyedAsyncAction', async () => {
        Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
        let now = 40_000;
        jest.spyOn(Date, 'now').mockImplementation(() => now);

        const received: string[] = [];
        const unsubscribe = subscribeToFeedbackToasts((payload) => {
            if (payload) received.push(payload.message);
        });

        let resolveOne!: () => void;
        let resolveTwo!: () => void;

        const { result } = await renderHook(() => useKeyedAsyncAction<string>('Processing item...'));

        let p1!: Promise<{ executed: boolean }>;
        let p1Dup!: Promise<{ executed: boolean }>;
        let p2!: Promise<{ executed: boolean }>;

        await act(async () => {
            p1 = result.current.runForKey(
                'row-1',
                () => new Promise<void>((res) => { resolveOne = res; })
            );
            p1Dup = result.current.runForKey(
                'row-1',
                async () => {},
                { busyMessage: 'Row 1 already processing...' }
            );
            p2 = result.current.runForKey(
                'row-2',
                () => new Promise<void>((res) => { resolveTwo = res; })
            );
        });

        expect(result.current.isKeyBusy('row-1')).toBe(true);
        expect(result.current.isKeyBusy('row-2')).toBe(true);
        expect(result.current.anyBusy).toBe(true);
        expect(await p1Dup).toEqual({ executed: false });
        expect(received).toContain('Row 1 already processing...');

        await act(async () => {
            resolveOne();
            await p1;
        });

        expect(result.current.isKeyBusy('row-1')).toBe(false);
        expect(result.current.isKeyBusy('row-2')).toBe(true);

        await act(async () => {
            resolveTwo();
            await p2;
        });

        expect(result.current.anyBusy).toBe(false);
        unsubscribe();
    });
});
