// src/events/ledgerEvents.ts
import { useEffect, useRef } from 'react';

export type LedgerDomain =
    | 'accounts'
    | 'transactions'
    | 'categories'
    | 'schedules'
    | 'budgets'
    | 'activity'
    | 'all';

type LedgerListener = (domains: readonly LedgerDomain[]) => void;

const listeners = new Set<LedgerListener>();

/**
 * Notifies subscribed screens/hooks that one or more ledger domains mutated.
 */
export const emitLedgerChange = (domain: LedgerDomain | readonly LedgerDomain[]): void => {
    const domainList = Array.isArray(domain) ? domain : [domain];
    listeners.forEach((listener) => {
        try {
            listener(domainList);
        } catch (err) {
            console.warn('[LedgerEvents] Listener error:', err);
        }
    });
};

/**
 * Subscribes to changes on any of the given domains (or `'all'`).
 * Returns an unsubscribe cleanup callback.
 */
export const subscribeLedgerChange = (
    domains: LedgerDomain | readonly LedgerDomain[],
    callback: (emitted: readonly LedgerDomain[]) => void
): (() => void) => {
    const interested = new Set(Array.isArray(domains) ? domains : [domains]);
    const listener: LedgerListener = (emitted) => {
        if (interested.has('all') || emitted.some((d) => d === 'all' || interested.has(d))) {
            callback(emitted);
        }
    };
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

/**
 * React hook that triggers `onRefresh` whenever any watched ledger domain changes.
 */
export const useLedgerRefresh = (
    domains: LedgerDomain | readonly LedgerDomain[],
    onRefresh: (emitted: readonly LedgerDomain[]) => void
): void => {
    const callbackRef = useRef(onRefresh);
    useEffect(() => {
        callbackRef.current = onRefresh;
    }, [onRefresh]);

    const domainKey = typeof domains === 'string' ? domains : domains.join('|');

    useEffect(() => {
        const list = domainKey.split('|').filter(Boolean) as LedgerDomain[];
        return subscribeLedgerChange(list, (emitted) => callbackRef.current(emitted));
    }, [domainKey]);
};
