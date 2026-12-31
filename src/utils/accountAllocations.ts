import { fromMinorUnits, roundMoney, toMinorUnits } from './moneyMath';

export const LOCAL_SPLIT_EXTRA_TX_LINKS_KEY = '@local_split_extra_tx_links_v1';

export interface AccountAllocation {
    accountId: number;
    amount: number;
}

export interface AllocationValidationResult {
    valid: boolean;
    totalAllocated: number;
    remaining: number;
    error?: string;
}

/**
 * Normalizes a list of account allocations by merging duplicate account IDs
 * and removing non-positive / invalid entries. Falls back to assigning the full
 * target amount to `fallbackAccountId` when no explicit allocations are given.
 */
export function normalizeAllocations(
    totalAmount: number,
    allocations?: AccountAllocation[] | null,
    fallbackAccountId?: number | null
): AccountAllocation[] {
    const cleanTotal = roundMoney(Math.max(0, totalAmount));
    if (cleanTotal <= 0) return [];

    if (allocations && allocations.length > 0) {
        const merged = new Map<number, number>();
        for (const item of allocations) {
            const accId = Number(item.accountId);
            const minor = toMinorUnits(item.amount);
            if (!Number.isFinite(accId) || accId <= 0 || minor <= 0) continue;
            merged.set(accId, (merged.get(accId) ?? 0) + minor);
        }
        if (merged.size > 0) {
            return Array.from(merged.entries()).map(([accountId, minor]) => ({
                accountId,
                amount: fromMinorUnits(minor),
            }));
        }
    }

    if (fallbackAccountId && Number(fallbackAccountId) > 0) {
        return [{ accountId: Number(fallbackAccountId), amount: cleanTotal }];
    }

    return [];
}

/**
 * Validates that explicit allocations sum exactly to `targetAmount` (in integer minor units).
 */
export function validateAllocations(
    targetAmount: number,
    allocations: AccountAllocation[]
): AllocationValidationResult {
    const targetMinor = toMinorUnits(Math.max(0, targetAmount));
    const normalized = normalizeAllocations(targetAmount, allocations);
    const totalMinor = normalized.reduce((sum, a) => sum + toMinorUnits(a.amount), 0);
    const remainingMinor = targetMinor - totalMinor;

    if (targetMinor > 0 && normalized.length === 0) {
        return {
            valid: false,
            totalAllocated: 0,
            remaining: fromMinorUnits(targetMinor),
            error: 'Allocate the amount to at least one account.',
        };
    }

    if (Math.abs(remainingMinor) > 0) {
        return {
            valid: false,
            totalAllocated: fromMinorUnits(totalMinor),
            remaining: fromMinorUnits(remainingMinor),
            error:
                remainingMinor > 0
                    ? `Allocate remaining ${fromMinorUnits(remainingMinor).toFixed(2)} across accounts.`
                    : `Over-allocated by ${fromMinorUnits(Math.abs(remainingMinor)).toFixed(2)}.`,
        };
    }

    return {
        valid: true,
        totalAllocated: fromMinorUnits(totalMinor),
        remaining: 0,
    };
}

/**
 * Greedily distributes an ordered list of needs (`slices`) across a multi-account
 * funding pool (`accountPool`) using exact integer minor units so every slice and
 * every account sums accurately without rounding drift.
 */
export function allocateSlicesAcrossAccounts(
    slices: { key: string; amount: number }[],
    accountPool: AccountAllocation[]
): Map<string, AccountAllocation[]> {
    const result = new Map<string, AccountAllocation[]>();
    const pool = accountPool
        .map((p) => ({ accountId: Number(p.accountId), minor: toMinorUnits(p.amount) }))
        .filter((p) => Number.isFinite(p.accountId) && p.accountId > 0 && p.minor > 0);

    let poolIdx = 0;

    for (const slice of slices) {
        let needMinor = toMinorUnits(Math.max(0, slice.amount));
        if (needMinor <= 0) {
            result.set(slice.key, []);
            continue;
        }

        const assigned = new Map<number, number>();
        while (needMinor > 0 && poolIdx < pool.length) {
            const avail = pool[poolIdx];
            if (avail.minor <= 0) {
                poolIdx++;
                continue;
            }
            const take = Math.min(needMinor, avail.minor);
            assigned.set(avail.accountId, (assigned.get(avail.accountId) ?? 0) + take);
            avail.minor -= take;
            needMinor -= take;
            if (avail.minor <= 0) {
                poolIdx++;
            }
        }

        result.set(
            slice.key,
            Array.from(assigned.entries()).map(([accountId, minor]) => ({
                accountId,
                amount: fromMinorUnits(minor),
            }))
        );
    }

    return result;
}

/**
 * Formats a concise human-readable label for one or multiple selected accounts.
 */
export function formatAllocatedAccountNames(
    allocations: AccountAllocation[],
    accounts: { id: number; name: string }[]
): string {
    const seen = new Set<number>();
    const names: string[] = [];
    for (const alloc of allocations) {
        if (alloc.amount <= 0 || seen.has(alloc.accountId)) continue;
        seen.add(alloc.accountId);
        const found = accounts.find((a) => a.id === alloc.accountId);
        if (found?.name) names.push(found.name);
    }
    if (names.length === 0) return 'Account';
    return names.join(', ');
}
