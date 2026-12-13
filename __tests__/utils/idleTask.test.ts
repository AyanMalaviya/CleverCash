import fs from 'fs';
import path from 'path';
import {
    cancelIdleTask,
    IdleDeadlineLike,
    runChunkedIdleWork,
    runIdleQueue,
    scheduleIdleTask,
} from '../../src/utils/idleTask';

const REPO_ROOT = path.resolve(__dirname, '../..');

function walkFiles(dir: string, exts: string[]): string[] {
    const results: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...walkFiles(full, exts));
        } else if (exts.some((ext) => entry.name.endsWith(ext))) {
            results.push(full);
        }
    }
    return results;
}

describe('idleTask scheduler (requestIdleCallback)', () => {
    const globalAny = globalThis as Record<string, unknown>;
    let origRic: unknown;
    let origCancelRic: unknown;

    beforeEach(() => {
        origRic = globalAny.requestIdleCallback;
        origCancelRic = globalAny.cancelIdleCallback;
    });

    afterEach(() => {
        if (origRic === undefined) {
            delete globalAny.requestIdleCallback;
        } else {
            globalAny.requestIdleCallback = origRic;
        }
        if (origCancelRic === undefined) {
            delete globalAny.cancelIdleCallback;
        } else {
            globalAny.cancelIdleCallback = origCancelRic;
        }
    });

    it('uses globalThis.requestIdleCallback and cancelIdleCallback when available', () => {
        let nextId = 10;
        const callbacks = new Map<number, (deadline: IdleDeadlineLike) => void>();
        const cancelSpy = jest.fn((id: number) => {
            callbacks.delete(id);
        });
        const ricSpy = jest.fn(
            (cb: (deadline: IdleDeadlineLike) => void, _options?: { timeout?: number }) => {
                const id = ++nextId;
                callbacks.set(id, cb);
                return id;
            }
        );

        globalAny.requestIdleCallback = ricSpy;
        globalAny.cancelIdleCallback = cancelSpy;

        const ran = jest.fn();
        const handle = scheduleIdleTask(ran, { timeout: 500 });
        expect(handle).toEqual({ kind: 'idle', id: 11 });
        expect(ricSpy).toHaveBeenCalledTimes(1);
        expect(ricSpy.mock.calls[0][1]).toEqual({ timeout: 500 });

        cancelIdleTask(handle);
        expect(cancelSpy).toHaveBeenCalledWith(11);
        expect(callbacks.size).toBe(0);

        const ranSecond = jest.fn();
        scheduleIdleTask(ranSecond);
        const secondCb = callbacks.get(12)!;
        secondCb({ didTimeout: false, timeRemaining: () => 15 });
        expect(ranSecond).toHaveBeenCalledTimes(1);
    });

    it('splits long work into smaller idle chunks across requestIdleCallback frames', async () => {
        const queued: Array<(deadline: IdleDeadlineLike) => void> = [];
        globalAny.requestIdleCallback = jest.fn((cb: (deadline: IdleDeadlineLike) => void) => {
            queued.push(cb);
            return queued.length;
        });
        globalAny.cancelIdleCallback = jest.fn();

        const visited: number[] = [];
        const items = [1, 2, 3, 4, 5, 6, 7];

        const workPromise = runChunkedIdleWork(
            items,
            (item) => {
                visited.push(item);
            },
            { maxItemsPerSlice: 3, minRemainingMs: 2, timeout: 1000 }
        );

        // Flush frame 1: maxItemsPerSlice = 3 -> processes [1, 2, 3]
        await Promise.resolve();
        expect(queued).toHaveLength(1);
        queued[0]({ didTimeout: false, timeRemaining: () => 16 });
        await new Promise((r) => setTimeout(r, 0));
        expect(visited).toEqual([1, 2, 3]);

        // Flush frame 2 with low remaining time after 1st item -> yields early!
        expect(queued).toHaveLength(2);
        queued[1]({ didTimeout: false, timeRemaining: () => 1 });
        await new Promise((r) => setTimeout(r, 0));
        expect(visited).toEqual([1, 2, 3, 4]);

        // Flush frame 3: processes remaining [5, 6, 7]
        expect(queued).toHaveLength(3);
        queued[2]({ didTimeout: false, timeRemaining: () => 20 });
        const result = await workPromise;

        expect(result).toEqual({ processed: 7, cancelled: false });
        expect(visited).toEqual([1, 2, 3, 4, 5, 6, 7]);
    });

    it('supports cancelling chunked idle work cleanly via AbortSignal', async () => {
        const queued: Array<(deadline: IdleDeadlineLike) => void> = [];
        const cancelSpy = jest.fn();
        globalAny.requestIdleCallback = jest.fn((cb: (deadline: IdleDeadlineLike) => void) => {
            queued.push(cb);
            return queued.length;
        });
        globalAny.cancelIdleCallback = cancelSpy;

        const controller = new AbortController();
        const processed: number[] = [];

        const promise = runChunkedIdleWork(
            [10, 20, 30, 40],
            (n) => {
                processed.push(n);
            },
            { maxItemsPerSlice: 2, signal: controller.signal }
        );

        await Promise.resolve();
        queued[0]({ didTimeout: false, timeRemaining: () => 12 });
        await new Promise((r) => setTimeout(r, 0));
        expect(processed).toEqual([10, 20]);

        controller.abort();
        const result = await promise;
        expect(result).toEqual({ processed: 2, cancelled: true });
        expect(cancelSpy).toHaveBeenCalledWith(2);
    });

    it('runs background tasks sequentially in runIdleQueue and stops on teardown', async () => {
        const queued = new Map<number, (deadline: IdleDeadlineLike) => void>();
        let nextId = 0;
        const cancelSpy = jest.fn((id: number) => {
            queued.delete(id);
        });
        globalAny.requestIdleCallback = jest.fn((cb: (deadline: IdleDeadlineLike) => void) => {
            const id = ++nextId;
            queued.set(id, cb);
            return id;
        });
        globalAny.cancelIdleCallback = cancelSpy;

        const order: string[] = [];
        const stopQueue = runIdleQueue([
            () => {
                order.push('first');
            },
            () => {
                order.push('second');
            },
            () => {
                order.push('third');
            },
        ]);

        // Run first task
        await Promise.resolve();
        queued.get(1)?.({ didTimeout: false, timeRemaining: () => 16 });
        await new Promise((r) => setTimeout(r, 0));
        expect(order).toEqual(['first']);
        expect(queued.has(2)).toBe(true);

        // Cancel before second runs
        stopQueue();
        expect(cancelSpy).toHaveBeenCalledWith(2);
        expect(order).toEqual(['first']);
    });

    it('falls back gracefully when requestIdleCallback is absent', async () => {
        delete globalAny.requestIdleCallback;
        delete globalAny.cancelIdleCallback;

        const out: number[] = [];
        const res = await runChunkedIdleWork([1, 2, 3, 4], (n) => {
            out.push(n);
        }, { maxItemsPerSlice: 2 });

        expect(res).toEqual({ processed: 4, cancelled: false });
        expect(out).toEqual([1, 2, 3, 4]);
    });

    it('never imports deprecated InteractionManager anywhere in src/ and schedules idle chunks instead', () => {
        const srcFiles = walkFiles(path.join(REPO_ROOT, 'src'), ['.ts', '.tsx']);
        const offenders: string[] = [];
        for (const file of srcFiles) {
            const content = fs.readFileSync(file, 'utf8');
            if (/\bInteractionManager\b/.test(content)) {
                offenders.push(path.relative(REPO_ROOT, file));
            }
        }
        expect(offenders).toEqual([]);

        const bootstrapSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/RootBootstrap.tsx'), 'utf8');
        const notifSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/services/NotificationService.ts'), 'utf8');
        const backupPayloadSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/services/BackupPayloadService.ts'), 'utf8');

        expect(bootstrapSrc).toContain('runIdleQueue');
        expect(bootstrapSrc).toContain('scheduleIdleTask');
        expect(notifSrc).toContain('runChunkedIdleWork');
        expect(backupPayloadSrc).toContain('runChunkedIdleWork');
    });
});
