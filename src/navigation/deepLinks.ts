/**
 * Maps legacy custom scheme deep links (e.g. clevercash://scan, clevercash://add)
 * into canonical Expo Router URLs for +native-intent and notification/shortcut handlers.
 */
export function resolveDeepLinkHref(rawUrl: string): string {
    if (!rawUrl) return '/';

    // Preserve direct Expo Router internal paths that already map to real routes
    const trimmed = rawUrl.trim();
    const isCustomOrHttp = /^(?:clevercash|https?):\/\//i.test(trimmed);
    const cleaned = isCustomOrHttp
        ? trimmed.replace(/^clevercash:\/\//i, '').replace(/^https?:\/\/[^/]+\//i, '')
        : trimmed;

    const [pathPart, queryPart] = cleaned.split('?');
    const normalizedPath = (pathPart || '').toLowerCase().replace(/^\/+|\/+$/g, '');

    if (!normalizedPath) {
        return queryPart ? `/?${queryPart}` : '/';
    }

    const searchParams: Record<string, string> = {};
    if (queryPart) {
        for (const pair of queryPart.split('&')) {
            const [rawK, rawV = ''] = pair.split('=');
            if (!rawK) continue;
            try {
                searchParams[decodeURIComponent(rawK).toLowerCase()] = decodeURIComponent(rawV);
            } catch {
                searchParams[rawK.toLowerCase()] = rawV;
            }
        }
    }

    const toQuery = (entries: Record<string, string | undefined>): string => {
        const qs = Object.entries(entries)
            .filter(([, v]) => v !== undefined && v !== '')
            .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v!)}`)
            .join('&');
        return qs ? `?${qs}` : '';
    };

    if (
        normalizedPath === 'scan' ||
        normalizedPath === 'scan-upi' ||
        normalizedPath === 'upi-scan' ||
        normalizedPath === 'scanner'
    ) {
        return `/${toQuery({ openScanner: '1', _t: String(Date.now()) })}`;
    }

    if (
        normalizedPath === 'add' ||
        normalizedPath === 'add-transaction' ||
        normalizedPath === 'transaction'
    ) {
        const typeParam = searchParams.type?.toUpperCase();
        return `/add-transaction${toQuery({
            amount: searchParams.amount,
            title: searchParams.title,
            type: typeParam === 'INCOME' ? 'INCOME' : 'EXPENSE',
        })}`;
    }

    if (normalizedPath === 'transfer' || normalizedPath === 'add-transfer') {
        return `/add-transfer${toQuery({
            amount: searchParams.amount,
            title: searchParams.title,
        })}`;
    }

    if (normalizedPath === 'groups') {
        return `/groups${toQuery(
            searchParams.groupid
                ? { openGroupId: searchParams.groupid, openTab: 'balances' }
                : {}
        )}`;
    }

    if (normalizedPath === 'dashboard') {
        return '/';
    }

    // Fall back to the normalized path if it already matches an Expo Router route
    return `/${normalizedPath}${queryPart ? `?${queryPart}` : ''}`;
}
