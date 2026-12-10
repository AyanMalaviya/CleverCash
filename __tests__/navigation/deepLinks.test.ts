import { resolveDeepLinkHref } from '../../src/navigation/deepLinks';

describe('resolveDeepLinkHref', () => {
    it('routes empty and dashboard links to root tab', () => {
        expect(resolveDeepLinkHref('')).toBe('/');
        expect(resolveDeepLinkHref('clevercash://dashboard')).toBe('/');
        expect(resolveDeepLinkHref('clevercash:///')).toBe('/');
    });

    it('maps UPI scan deep links with openScanner=1', () => {
        const href = resolveDeepLinkHref('clevercash://scan');
        expect(href).toMatch(/^\/\?openScanner=1&_t=\d+$/);
        expect(resolveDeepLinkHref('clevercash://upi-scan')).toMatch(/^\/\?openScanner=1&_t=\d+$/);
    });

    it('maps transaction and transfer deep links with query parameters', () => {
        expect(resolveDeepLinkHref('clevercash://add?amount=250&title=Lunch')).toBe(
            '/add-transaction?amount=250&title=Lunch&type=EXPENSE'
        );
        expect(resolveDeepLinkHref('clevercash://add-transaction?type=income&amount=5000')).toBe(
            '/add-transaction?amount=5000&type=INCOME'
        );
        expect(resolveDeepLinkHref('clevercash://transfer?amount=1200&title=Rent')).toBe(
            '/add-transfer?amount=1200&title=Rent'
        );
    });

    it('maps group invite deep links to /groups with openGroupId', () => {
        expect(resolveDeepLinkHref('clevercash://groups?groupid=grp_123')).toBe(
            '/groups?openGroupId=grp_123&openTab=balances'
        );
        expect(resolveDeepLinkHref('https://clevercash.app/groups?groupId=abc')).toBe(
            '/groups?openGroupId=abc&openTab=balances'
        );
    });

    it('preserves direct internal paths cleanly', () => {
        expect(resolveDeepLinkHref('/settings')).toBe('/settings');
        expect(resolveDeepLinkHref('clevercash://iou-accounts')).toBe('/iou-accounts');
    });
});
