const mockDb = {
    getFirstAsync: jest.fn(),
    getAllAsync: jest.fn(),
    runAsync: jest.fn(),
};

jest.mock('../../src/database/db', () => ({
    openDatabase: jest.fn(async () => mockDb),
}));

import {
    clearActivityLogs,
    dismissNotification,
    getUnreadNotificationCount,
    logNotificationAlert,
    markAllNotificationsRead,
    markNotificationRead,
    parseActivityMetadata,
} from '../../src/services/ActivityLogService';
import { DEFAULT_CATEGORIES } from '../../src/database/defaultCategories';
import en from '../../src/i18n/locales/en';
import gu from '../../src/i18n/locales/gu';
import hi from '../../src/i18n/locales/hi';

const mciGlyphs = require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json');

describe('Notification inbox persistence & UI integrity checks', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockDb.runAsync.mockResolvedValue({ changes: 1, lastInsertRowId: 10 });
    });

    it('logs unread alerts with dedupeKey check and skips duplicate active alerts', async () => {
        mockDb.getFirstAsync.mockResolvedValueOnce(null);

        await logNotificationAlert({
            action: 'PAYMENT_DUE',
            title: 'Payment Due: Rent',
            details: 'Waiting for approval',
            dedupeKey: 'payment_due_1_2026-12-01',
            metadata: { scheduleId: 1, pendingId: 44 },
        });

        expect(mockDb.runAsync).toHaveBeenCalledTimes(1);
        const [, params] = mockDb.runAsync.mock.calls[0];
        expect(params[0]).toBe('NOTIFICATION');
        expect(params[10]).toBe(0); // is_read = 0
        expect(parseActivityMetadata(params[12])).toMatchObject({
            scheduleId: 1,
            pendingId: 44,
            dedupeKey: 'payment_due_1_2026-12-01',
        });

        // Second insert with same active dedupeKey is skipped cleanly
        mockDb.getFirstAsync.mockResolvedValueOnce({ id: 10 });
        await logNotificationAlert({
            action: 'PAYMENT_DUE',
            title: 'Payment Due: Rent',
            dedupeKey: 'payment_due_1_2026-12-01',
        });
        expect(mockDb.runAsync).toHaveBeenCalledTimes(1);
    });

    it('tracks unread count, marks single/all read, and dismisses/clears notifications', async () => {
        mockDb.getFirstAsync.mockResolvedValueOnce({ cnt: 3 });
        expect(await getUnreadNotificationCount()).toBe(3);

        await markNotificationRead(10);
        expect(mockDb.runAsync).toHaveBeenLastCalledWith(
            expect.stringContaining('UPDATE activity_logs SET is_read = 1'),
            [10]
        );

        await markAllNotificationsRead();
        expect(mockDb.runAsync).toHaveBeenLastCalledWith(
            expect.stringContaining("category = 'NOTIFICATION'")
        );

        await dismissNotification(10);
        expect(mockDb.runAsync).toHaveBeenLastCalledWith(
            'DELETE FROM activity_logs WHERE id = ?',
            [10]
        );

        await clearActivityLogs({ categories: ['NOTIFICATION'], onlyRead: true });
        expect(mockDb.runAsync).toHaveBeenLastCalledWith(
            expect.stringContaining('COALESCE(is_read, 1) = 1'),
            ['NOTIFICATION']
        );
    });

    it('uses concise non-truncated account type labels across supported locales', () => {
        for (const locale of [en, gu, hi]) {
            expect(locale.manageAccounts.iouAccount).not.toContain('/');
            expect(locale.manageAccounts.iouAccount.length).toBeLessThanOrEqual(12);
            expect(locale.manageAccounts.bankAccount.length).toBeLessThanOrEqual(12);
            expect(locale.manageAccounts.creditCard.length).toBeLessThanOrEqual(12);
            expect(locale.manageAccounts.cashAccount.length).toBeLessThanOrEqual(12);
        }
    });

    it('uses only valid MaterialCommunityIcons glyphs across default categories and receipt dialogs', () => {
        for (const cat of DEFAULT_CATEGORIES) {
            expect(mciGlyphs).toHaveProperty(cat.icon);
        }
        expect(mciGlyphs).toHaveProperty('receipt-text-outline');
        expect(mciGlyphs).toHaveProperty('airplane');
        expect(mciGlyphs).toHaveProperty('credit-card');
        expect(mciGlyphs).toHaveProperty('credit-card-outline');
        expect(mciGlyphs).toHaveProperty('trash-can-outline');
    });
});
