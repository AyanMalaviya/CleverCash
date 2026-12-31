// __tests__/services/ScheduledPaymentNotificationAccept.test.ts

interface MockAccountRow {
    id: number;
    name: string;
    type: 'BANK' | 'CASH' | 'CREDIT' | 'IOU';
    balance: number;
    initial_balance: number;
    currency: string;
}

interface MockCategoryRow {
    id: number;
    name: string;
    icon: string;
    color: string;
}

interface MockScheduleRow {
    id: number;
    amount: number;
    type: 'INCOME' | 'EXPENSE';
    account_id: number;
    title: string;
    frequency: string;
    next_due_date: string;
    is_active: number;
    category_id: number | null;
    last_resolved_due_date?: string | null;
}

interface MockPendingRow {
    id: number;
    schedule_id: number | null;
    title: string;
    amount: number;
    type: 'INCOME' | 'EXPENSE';
    due_date: string;
    account_id: number;
    category_id: number | null;
}

interface MockTxRow {
    id: number;
    amount: number;
    type: string;
    account_id: number;
    category_id: number | null;
    title: string;
    notes: string | null;
    date: string;
}

function createStatefulMockSqliteDb() {
    let inTx = false;
    let nextPendingId = 100;
    let nextTxId = 500;
    let nextActivityId = 900;

    const state = {
        accounts: [] as MockAccountRow[],
        categories: [] as MockCategoryRow[],
        scheduled_payments: [] as MockScheduleRow[],
        pending_approvals: [] as MockPendingRow[],
        transactions: [] as MockTxRow[],
        activity_logs: [] as any[],
        txBegunCount: 0,
    };

    const delayTick = () => new Promise((r) => setTimeout(r, 2));

    const db = {
        execAsync: jest.fn(async (sql: string) => {
            const upper = sql.trim().toUpperCase();
            if (upper.startsWith('BEGIN')) {
                await delayTick();
                if (inTx) {
                    throw new Error(
                        "Call to function 'NativeDatabase.execAsync' has been rejected -> Error code : cannot start a transaction within a transaction"
                    );
                }
                inTx = true;
                state.txBegunCount += 1;
                return;
            }
            if (upper.startsWith('COMMIT')) {
                if (!inTx) throw new Error('cannot commit - no transaction is active');
                inTx = false;
                return;
            }
            if (upper.startsWith('ROLLBACK')) {
                if (!inTx) throw new Error('cannot rollback - no transaction is active');
                inTx = false;
                return;
            }
        }),

        getAllAsync: jest.fn(async (sql: string, params: any[] = []) => {
            await delayTick();
            if (sql.includes('FROM scheduled_payments WHERE is_active = 1')) {
                return state.scheduled_payments.filter((s) => s.is_active === 1).map((s) => ({ ...s }));
            }
            if (sql.includes('FROM scheduled_payments')) {
                return state.scheduled_payments.map((s) => ({ ...s }));
            }
            if (sql.includes('FROM pending_approvals')) {
                return state.pending_approvals.map((p) => ({ ...p }));
            }
            if (sql.includes('FROM activity_logs')) {
                return state.activity_logs.map((a) => ({ ...a }));
            }
            if (sql.includes('FROM accounts')) {
                return state.accounts.map((a) => ({ ...a }));
            }
            if (sql.includes('FROM categories')) {
                return state.categories.map((c) => ({ ...c }));
            }
            return [];
        }),

        getFirstAsync: jest.fn(async (sql: string, params: any[] = []) => {
            await delayTick();
            if (sql.includes('FROM accounts WHERE id = ?')) {
                const row = state.accounts.find((a) => a.id === Number(params[0]));
                return row ? { ...row } : null;
            }
            if (sql.includes('FROM categories WHERE id = ?')) {
                const row = state.categories.find((c) => c.id === Number(params[0]));
                return row ? { ...row } : null;
            }
            if (sql.includes('FROM pending_approvals WHERE schedule_id = ?')) {
                const row = state.pending_approvals.find((p) => p.schedule_id === Number(params[0]));
                return row ? { ...row } : null;
            }
            if (sql.includes('FROM pending_approvals WHERE id = ?')) {
                const row = state.pending_approvals.find((p) => p.id === Number(params[0]));
                return row ? { ...row } : null;
            }
            if (sql.includes('FROM scheduled_payments WHERE id = ?')) {
                const row = state.scheduled_payments.find((s) => s.id === Number(params[0]));
                return row ? { ...row } : null;
            }
            if (sql.includes('FROM activity_logs')) {
                return null;
            }
            return null;
        }),

        runAsync: jest.fn(async (sql: string, params: any[] = []) => {
            await delayTick();

            if (sql.includes('INSERT INTO pending_approvals')) {
                const [schedule_id, title, amount, type, due_date, account_id, category_id] = params;
                if (!state.accounts.some((a) => a.id === Number(account_id))) {
                    throw new Error('FOREIGN KEY constraint failed (code 787)');
                }
                if (category_id !== null && category_id !== undefined && !state.categories.some((c) => c.id === Number(category_id))) {
                    throw new Error('FOREIGN KEY constraint failed (code 787)');
                }
                const id = ++nextPendingId;
                state.pending_approvals.push({
                    id,
                    schedule_id,
                    title,
                    amount,
                    type,
                    due_date,
                    account_id,
                    category_id: category_id ?? null,
                });
                return { changes: 1, lastInsertRowId: id };
            }

            if (sql.includes('INSERT INTO transactions')) {
                const [amount, type, account_id, category_id, title, notes, date] = params;
                if (!state.accounts.some((a) => a.id === Number(account_id))) {
                    throw new Error('FOREIGN KEY constraint failed (code 787)');
                }
                if (category_id !== null && category_id !== undefined && !state.categories.some((c) => c.id === Number(category_id))) {
                    throw new Error('FOREIGN KEY constraint failed (code 787)');
                }
                const id = ++nextTxId;
                state.transactions.push({
                    id,
                    amount,
                    type,
                    account_id,
                    category_id: category_id ?? null,
                    title,
                    notes,
                    date,
                });
                return { changes: 1, lastInsertRowId: id };
            }

            if (sql.includes('UPDATE accounts SET balance = balance + ? WHERE id = ?')) {
                const [delta, id] = params;
                const acc = state.accounts.find((a) => a.id === Number(id));
                if (acc) {
                    acc.balance += Number(delta);
                    return { changes: 1, lastInsertRowId: 0 };
                }
                return { changes: 0, lastInsertRowId: 0 };
            }

            if (sql.includes('UPDATE scheduled_payments SET is_active = 0, last_resolved_due_date = ? WHERE id = ?')) {
                const [resolved, id] = params;
                const s = state.scheduled_payments.find((row) => row.id === Number(id));
                if (s) {
                    s.is_active = 0;
                    s.last_resolved_due_date = resolved;
                }
                return { changes: s ? 1 : 0, lastInsertRowId: 0 };
            }

            if (sql.includes('UPDATE scheduled_payments SET is_active = 0 WHERE id = ?')) {
                const [id] = params;
                const s = state.scheduled_payments.find((row) => row.id === Number(id));
                if (s) s.is_active = 0;
                return { changes: s ? 1 : 0, lastInsertRowId: 0 };
            }

            if (sql.includes('UPDATE scheduled_payments SET next_due_date = ?, last_resolved_due_date = ? WHERE id = ?')) {
                const [next_due_date, resolved, id] = params;
                const s = state.scheduled_payments.find((row) => row.id === Number(id));
                if (s) {
                    s.next_due_date = next_due_date;
                    s.last_resolved_due_date = resolved;
                }
                return { changes: s ? 1 : 0, lastInsertRowId: 0 };
            }

            if (sql.includes('UPDATE scheduled_payments SET last_resolved_due_date = ? WHERE id = ?')) {
                const [resolved, id] = params;
                const s = state.scheduled_payments.find((row) => row.id === Number(id));
                if (s) s.last_resolved_due_date = resolved;
                return { changes: s ? 1 : 0, lastInsertRowId: 0 };
            }

            if (sql.includes('UPDATE scheduled_payments SET next_due_date = ? WHERE id = ?')) {
                const [next_due_date, id] = params;
                const s = state.scheduled_payments.find((row) => row.id === Number(id));
                if (s) s.next_due_date = next_due_date;
                return { changes: s ? 1 : 0, lastInsertRowId: 0 };
            }

            if (sql.includes('DELETE FROM pending_approvals WHERE id = ?')) {
                const before = state.pending_approvals.length;
                state.pending_approvals = state.pending_approvals.filter((p) => p.id !== Number(params[0]));
                return { changes: before - state.pending_approvals.length, lastInsertRowId: 0 };
            }

            if (sql.includes('DELETE FROM pending_approvals WHERE schedule_id = ?')) {
                const before = state.pending_approvals.length;
                state.pending_approvals = state.pending_approvals.filter((p) => p.schedule_id !== Number(params[0]));
                return { changes: before - state.pending_approvals.length, lastInsertRowId: 0 };
            }

            if (sql.includes('INSERT INTO activity_logs')) {
                const id = ++nextActivityId;
                state.activity_logs.push({ id, params });
                return { changes: 1, lastInsertRowId: id };
            }

            if (sql.includes('UPDATE activity_logs')) {
                return { changes: 1, lastInsertRowId: 0 };
            }

            return { changes: 0, lastInsertRowId: 0 };
        }),
    };

    const reset = () => {
        inTx = false;
        nextPendingId = 100;
        nextTxId = 500;
        nextActivityId = 900;
        state.accounts = [
            { id: 1, name: 'Main Bank', type: 'BANK', balance: 5000, initial_balance: 5000, currency: 'INR' },
        ];
        state.categories = [
            { id: 10, name: 'Utilities', icon: 'lightning-bolt', color: '#9c27b0' },
        ];
        state.scheduled_payments = [];
        state.pending_approvals = [];
        state.transactions = [];
        state.activity_logs = [];
        state.txBegunCount = 0;
    };

    reset();
    return { db, state, reset };
}

const mockSqlite = createStatefulMockSqliteDb();

jest.mock('../../src/database/db', () => ({
    openDatabase: jest.fn(async () => mockSqlite.db),
    initializeDatabase: jest.fn(async () => {}),
    resetDatabaseConnection: jest.fn(async () => {}),
}));

const mockEmitLedgerChange = jest.fn();
jest.mock('../../src/events/ledgerEvents', () => ({
    emitLedgerChange: (...args: any[]) => mockEmitLedgerChange(...args),
}));

jest.mock('../../src/services/AutoBackupService', () => ({
    triggerAutoBackupAfterTransaction: jest.fn(),
}));

const mockCheckBudget = jest.fn(async () => {});
jest.mock('../../src/services/BudgetAlertService', () => ({
    checkAndNotifyBudgetCrossing: (...args: any[]) => mockCheckBudget(...(args as [])),
}));

const scheduledOsNotifications: any[] = [];

jest.mock('expo-notifications', () => ({
    setNotificationHandler: jest.fn(),
    setNotificationCategoryAsync: jest.fn(async () => {}),
    setNotificationChannelAsync: jest.fn(async () => {}),
    scheduleNotificationAsync: jest.fn(async (req: any) => {
        const id = req?.identifier || `notif_${scheduledOsNotifications.length + 1}`;
        const existingIdx = scheduledOsNotifications.findIndex((n) => n.identifier === id);
        const entry = {
            identifier: id,
            content: req.content || {},
            trigger: req.trigger || {},
        };
        if (existingIdx >= 0) {
            scheduledOsNotifications[existingIdx] = entry;
        } else {
            scheduledOsNotifications.push(entry);
        }
        return id;
    }),
    cancelScheduledNotificationAsync: jest.fn(async (id: string) => {
        const idx = scheduledOsNotifications.findIndex((n) => n.identifier === id);
        if (idx >= 0) scheduledOsNotifications.splice(idx, 1);
    }),
    getAllScheduledNotificationsAsync: jest.fn(async () => [...scheduledOsNotifications]),
    dismissNotificationAsync: jest.fn(async () => {}),
    getPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
    requestPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
    registerTaskAsync: jest.fn(async () => null),
    BackgroundNotificationTaskResult: { NewData: 0, NoData: 1, Failed: 2 },
    AndroidImportance: { HIGH: 4, DEFAULT: 3, MAX: 5 },
    AndroidNotificationVisibility: { PUBLIC: 1 },
    SchedulableTriggerInputTypes: { DATE: 'date' },
}));

import * as Notifications from 'expo-notifications';
import { processScheduledPayments } from '../../src/database/services';
import {
    handlePaymentNotificationAction,
    schedulePaymentNotification,
    setupNotificationCategories,
    syncScheduledPaymentNotifications,
} from '../../src/services/NotificationService';
import { handleBackgroundNotificationTask } from '../../src/services/NotificationBackgroundTask';

describe('Scheduled payment notification bar ACCEPT regression tests', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        scheduledOsNotifications.length = 0;
        mockSqlite.reset();
    });

    it('serializes concurrent processScheduledPayments and notification ACCEPT without SQLite transaction collisions', async () => {
        const pastDueIso = new Date(Date.now() - 60_000).toISOString();
        mockSqlite.state.scheduled_payments.push({
            id: 1,
            amount: 850,
            type: 'EXPENSE',
            account_id: 1,
            title: 'Fiber Internet',
            frequency: 'ONCE',
            next_due_date: pastDueIso,
            is_active: 1,
            category_id: 10,
        });

        const [res1, res2, acceptRes] = await Promise.all([
            processScheduledPayments(),
            processScheduledPayments(),
            handlePaymentNotificationAction(
                'ACCEPT',
                {
                    type: 'SCHEDULED_PAYMENT',
                    scheduleId: 1,
                    accountId: 1,
                    categoryId: 10,
                    title: 'Fiber Internet',
                    amount: 850,
                    paymentType: 'EXPENSE',
                },
                'scheduled_payment_1_0'
            ),
        ]);

        expect(res1).toBeUndefined();
        expect(res2).toBeUndefined();
        expect(acceptRes).toEqual({
            success: true,
            handled: true,
            message: 'Payment for Fiber Internet approved.',
        });

        // Logged transaction once, deducted once, cleared pending, and completed ONCE schedule
        expect(mockSqlite.state.transactions).toHaveLength(1);
        expect(mockSqlite.state.transactions[0]).toMatchObject({
            amount: 850,
            type: 'EXPENSE',
            account_id: 1,
            category_id: 10,
            title: 'Fiber Internet',
        });
        expect(mockSqlite.state.accounts[0].balance).toBe(4150);
        expect(mockSqlite.state.pending_approvals).toHaveLength(0);
        expect(mockSqlite.state.scheduled_payments[0].is_active).toBe(0);
        expect(mockEmitLedgerChange).toHaveBeenCalledWith(['transactions', 'accounts']);
        expect(mockCheckBudget).toHaveBeenCalledWith(10);
    });

    it('handles recurring ACCEPT via schedule fallback and advances next_due_date strictly into future', async () => {
        const soonFuture = new Date(Date.now() + 10_000).toISOString();
        mockSqlite.state.scheduled_payments.push({
            id: 2,
            amount: 1200,
            type: 'EXPENSE',
            account_id: 1,
            title: 'Gym Membership',
            frequency: 'MONTHLY',
            next_due_date: soonFuture,
            is_active: 1,
            category_id: 10,
        });

        const acceptRes = await handlePaymentNotificationAction(
            'ACCEPT',
            {
                type: 'SCHEDULED_PAYMENT',
                scheduleId: 2,
                accountId: 1,
                categoryId: 10,
                title: 'Gym Membership',
                amount: 1200,
                paymentType: 'EXPENSE',
            },
            'scheduled_payment_2_0'
        );

        expect(acceptRes).toEqual({
            success: true,
            handled: true,
            message: 'Payment for Gym Membership approved.',
        });
        expect(mockSqlite.state.transactions).toHaveLength(1);
        expect(mockSqlite.state.accounts[0].balance).toBe(3800);
        expect(mockSqlite.state.scheduled_payments[0].is_active).toBe(1);
        expect(new Date(mockSqlite.state.scheduled_payments[0].next_due_date).getTime()).toBeGreaterThan(Date.now());
        expect(mockEmitLedgerChange).toHaveBeenCalledWith(['transactions', 'accounts']);
    });

    it('gracefully falls back category_id to NULL if category was deleted before notification ACCEPT', async () => {
        const pastDueIso = new Date(Date.now() - 30_000).toISOString();
        mockSqlite.state.scheduled_payments.push({
            id: 3,
            amount: 300,
            type: 'EXPENSE',
            account_id: 1,
            title: 'Cloud Storage',
            frequency: 'ONCE',
            next_due_date: pastDueIso,
            is_active: 1,
            category_id: 999, // Category removed cleanly earlier or stale notification FK
        });

        const acceptRes = await handlePaymentNotificationAction(
            'ACCEPT',
            {
                type: 'SCHEDULED_PAYMENT',
                scheduleId: 3,
                accountId: 1,
                categoryId: 999,
                title: 'Cloud Storage',
                amount: 300,
                paymentType: 'EXPENSE',
            },
            'scheduled_payment_3_0'
        );

        expect(acceptRes.success).toBe(true);
        expect(mockSqlite.state.transactions).toHaveLength(1);
        expect(mockSqlite.state.transactions[0].category_id).toBeNull();
        expect(mockSqlite.state.accounts[0].balance).toBe(4700);
    });

    it('returns friendly non-crashing error if linked account was deleted instead of raw SQLite rollback error', async () => {
        const soonFuture = new Date(Date.now() + 10_000).toISOString();
        mockSqlite.state.scheduled_payments.push({
            id: 4,
            amount: 500,
            type: 'EXPENSE',
            account_id: 888,
            title: 'Deleted Card Bill',
            frequency: 'ONCE',
            next_due_date: soonFuture,
            is_active: 1,
            category_id: 10,
        });

        const acceptRes = await handlePaymentNotificationAction(
            'ACCEPT',
            {
                type: 'SCHEDULED_PAYMENT',
                scheduleId: 4,
                accountId: 888,
                categoryId: 10,
                title: 'Deleted Card Bill',
                amount: 500,
                paymentType: 'EXPENSE',
            },
            'scheduled_payment_4_0'
        );

        expect(acceptRes.success).toBe(false);
        expect(acceptRes.handled).toBe(true);
        expect(acceptRes.message).toMatch(/account linked to this scheduled payment no longer exists/i);
        expect(mockSqlite.state.transactions).toHaveLength(0);
    });

    it('does not double-charge if an already completed ONCE payment notification is tapped again', async () => {
        const pastDueIso = new Date(Date.now() - 60_000).toISOString();
        mockSqlite.state.scheduled_payments.push({
            id: 5,
            amount: 450,
            type: 'EXPENSE',
            account_id: 1,
            title: 'Water Bill',
            frequency: 'ONCE',
            next_due_date: pastDueIso,
            is_active: 1,
            category_id: 10,
        });

        const payload = {
            type: 'SCHEDULED_PAYMENT' as const,
            scheduleId: 5,
            accountId: 1,
            categoryId: 10,
            title: 'Water Bill',
            amount: 450,
            paymentType: 'EXPENSE' as const,
        };

        const first = await handlePaymentNotificationAction('ACCEPT', payload, 'scheduled_payment_5_0');
        const second = await handlePaymentNotificationAction('ACCEPT', payload, 'scheduled_payment_5_0');

        expect(first.success).toBe(true);
        expect(second).toMatchObject({
            success: true,
            handled: true,
            alreadyProcessed: true,
        });
        expect(mockSqlite.state.transactions).toHaveLength(1);
        expect(mockSqlite.state.accounts[0].balance).toBe(4550);
    });

    it('enforces per-cycle idempotency across recurring MONTHLY notifications while permitting next month', async () => {
        const decCycle = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
        const janCycle = new Date(Date.now() + 33 * 24 * 60 * 60 * 1000).toISOString();

        mockSqlite.state.scheduled_payments.push({
            id: 6,
            amount: 1500,
            type: 'EXPENSE',
            account_id: 1,
            title: 'Gym AutoPay',
            frequency: 'MONTHLY',
            next_due_date: decCycle,
            is_active: 1,
            category_id: 10,
            last_resolved_due_date: null,
        });

        // First ACCEPT for Dec cycle
        const decFirst = await handlePaymentNotificationAction(
            'ACCEPT',
            {
                type: 'SCHEDULED_PAYMENT',
                scheduleId: 6,
                accountId: 1,
                categoryId: 10,
                title: 'Gym AutoPay',
                amount: 1500,
                paymentType: 'EXPENSE',
                dueDate: decCycle,
            },
            'scheduled_payment_6_0'
        );

        expect(decFirst).toMatchObject({ success: true, handled: true });
        expect(mockSqlite.state.transactions).toHaveLength(1);
        expect(mockSqlite.state.accounts[0].balance).toBe(3500);
        expect(mockSqlite.state.scheduled_payments[0].last_resolved_due_date).toBe(decCycle);

        // Stale Dec alarm tapped again must NOT double-charge
        const decReplay = await handlePaymentNotificationAction(
            'ACCEPT',
            {
                type: 'SCHEDULED_PAYMENT',
                scheduleId: 6,
                accountId: 1,
                categoryId: 10,
                title: 'Gym AutoPay',
                amount: 1500,
                paymentType: 'EXPENSE',
                dueDate: decCycle,
            },
            'scheduled_payment_6_replay'
        );

        expect(decReplay).toMatchObject({
            success: true,
            handled: true,
            alreadyProcessed: true,
        });
        expect(mockSqlite.state.transactions).toHaveLength(1);
        expect(mockSqlite.state.accounts[0].balance).toBe(3500);

        // Next month's cycle (Jan) processes cleanly
        const janPay = await handlePaymentNotificationAction(
            'ACCEPT',
            {
                type: 'SCHEDULED_PAYMENT',
                scheduleId: 6,
                accountId: 1,
                categoryId: 10,
                title: 'Gym AutoPay',
                amount: 1500,
                paymentType: 'EXPENSE',
                dueDate: janCycle,
            },
            'scheduled_payment_6_1'
        );

        expect(janPay).toMatchObject({ success: true, handled: true });
        expect(mockSqlite.state.transactions).toHaveLength(2);
        expect(mockSqlite.state.accounts[0].balance).toBe(2000);
    });

    it('handles OS-level REJECT (Skip) by advancing recurring schedule cleanly without changing balance', async () => {
        const dueIso = new Date(Date.now() + 30_000).toISOString();
        mockSqlite.state.scheduled_payments.push({
            id: 7,
            amount: 600,
            type: 'EXPENSE',
            account_id: 1,
            title: 'Streaming Plan',
            frequency: 'MONTHLY',
            next_due_date: dueIso,
            is_active: 1,
            category_id: 10,
            last_resolved_due_date: null,
        });

        const skipRes = await handlePaymentNotificationAction(
            'REJECT',
            {
                type: 'SCHEDULED_PAYMENT',
                scheduleId: 7,
                accountId: 1,
                title: 'Streaming Plan',
                amount: 600,
                paymentType: 'EXPENSE',
                dueDate: dueIso,
            },
            'scheduled_payment_7_0'
        );

        expect(skipRes).toMatchObject({
            success: true,
            handled: true,
            message: 'Payment for Streaming Plan skipped.',
        });
        expect(mockSqlite.state.transactions).toHaveLength(0);
        expect(mockSqlite.state.accounts[0].balance).toBe(5000);
        expect(mockSqlite.state.scheduled_payments[0].last_resolved_due_date).toBe(dueIso);
        expect(new Date(mockSqlite.state.scheduled_payments[0].next_due_date).getTime()).toBeGreaterThan(
            new Date(dueIso).getTime()
        );
    });

    it('preserves active 5-second immediate grace alarm when syncScheduledPaymentNotifications runs right after save', async () => {
        const justNow = new Date(Date.now() - 2000);
        mockSqlite.state.scheduled_payments.push({
            id: 8,
            amount: 250,
            type: 'EXPENSE',
            account_id: 1,
            title: 'Instant Test Bill',
            frequency: 'ONCE',
            next_due_date: justNow.toISOString(),
            is_active: 1,
            category_id: 10,
            last_resolved_due_date: null,
        });

        await schedulePaymentNotification(
            'Instant Test Bill',
            250,
            justNow,
            'ONCE',
            {
                scheduleId: 8,
                accountId: 1,
                categoryId: 10,
                paymentType: 'EXPENSE',
            },
            { allowImmediatePastGrace: true }
        );

        expect(scheduledOsNotifications).toHaveLength(1);
        expect(scheduledOsNotifications[0].identifier).toBe('scheduled_payment_8_0');
        expect(scheduledOsNotifications[0].content.data.isImmediateGrace).toBe(true);

        const syncRes = await syncScheduledPaymentNotifications();
        expect(syncRes.permissionGranted).toBe(true);
        expect(syncRes.scheduledAlarms).toBe(1);
        expect(scheduledOsNotifications).toHaveLength(1);
        expect(scheduledOsNotifications[0].identifier).toBe('scheduled_payment_8_0');
    });

    it('configures PAYMENT_ACTION category with background ACCEPT, DELAY_1H, and REJECT buttons', async () => {
        await setupNotificationCategories(true);
        expect(Notifications.setNotificationCategoryAsync).toHaveBeenCalledWith(
            'PAYMENT_ACTION',
            [
                expect.objectContaining({
                    identifier: 'ACCEPT',
                    options: expect.objectContaining({ opensAppToForeground: false }),
                }),
                expect.objectContaining({
                    identifier: 'DELAY_1H',
                    options: expect.objectContaining({ opensAppToForeground: false }),
                }),
                expect.objectContaining({
                    identifier: 'REJECT',
                    options: expect.objectContaining({ opensAppToForeground: false, isDestructive: true }),
                }),
            ]
        );
    });

    it('executes headless background notification task for ACCEPT without launching foreground UI', async () => {
        mockSqlite.state.scheduled_payments.push({
            id: 9,
            amount: 700,
            type: 'EXPENSE',
            account_id: 1,
            title: 'Power Bill',
            frequency: 'ONCE',
            next_due_date: new Date(Date.now() - 10_000).toISOString(),
            is_active: 1,
            category_id: 10,
            last_resolved_due_date: null,
        });

        const taskResult = await handleBackgroundNotificationTask({
            data: {
                actionIdentifier: 'ACCEPT',
                notification: {
                    date: Date.now(),
                    request: {
                        identifier: 'scheduled_payment_9_0',
                        content: {
                            title: 'Payment Due!',
                            data: {
                                type: 'SCHEDULED_PAYMENT',
                                scheduleId: 9,
                                accountId: 1,
                                categoryId: 10,
                                title: 'Power Bill',
                                amount: 700,
                                paymentType: 'EXPENSE',
                            },
                        },
                    },
                },
            },
            error: null,
        });

        expect(taskResult).toBe(0); // BackgroundNotificationTaskResult.NewData
        expect(mockSqlite.state.transactions).toHaveLength(1);
        expect(mockSqlite.state.accounts[0].balance).toBe(4300);
        expect(mockSqlite.state.scheduled_payments[0].is_active).toBe(0);
    });
});
