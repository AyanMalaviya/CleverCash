// src/utils/moneyMath.ts

const DEFAULT_DECIMALS = 2;

const scaleFactor = (decimals: number): number => Math.pow(10, Math.max(0, Math.trunc(decimals)));

/**
 * Converts a decimal currency value into an exact integer in minor units
 * (e.g., paise / cents) so arithmetic never accumulates IEEE-754 drift.
 */
export const toMinorUnits = (
    amount: number | string | null | undefined,
    decimals = DEFAULT_DECIMALS
): number => {
    const num = typeof amount === 'number' ? amount : Number(amount);
    if (!Number.isFinite(num) || num === 0) return 0;

    const factor = scaleFactor(decimals);
    const eps = Math.pow(10, -(Math.max(0, Math.trunc(decimals)) + 6));
    const rounded = Math.round((Math.abs(num) + eps) * factor);
    return num < 0 ? -rounded : rounded;
};

/**
 * Converts integer minor units back into a decimal currency number.
 */
export const fromMinorUnits = (minorUnits: number, decimals = DEFAULT_DECIMALS): number => {
    if (!Number.isFinite(minorUnits) || minorUnits === 0) return 0;
    const factor = scaleFactor(decimals);
    return Math.round(minorUnits) / factor;
};

export const roundMoney = (
    amount: number | string | null | undefined,
    decimals = DEFAULT_DECIMALS
): number => fromMinorUnits(toMinorUnits(amount, decimals), decimals);

export const addMoney = (a: number, b: number, decimals = DEFAULT_DECIMALS): number =>
    fromMinorUnits(toMinorUnits(a, decimals) + toMinorUnits(b, decimals), decimals);

export const subMoney = (a: number, b: number, decimals = DEFAULT_DECIMALS): number =>
    fromMinorUnits(toMinorUnits(a, decimals) - toMinorUnits(b, decimals), decimals);

export const absMoney = (a: number, decimals = DEFAULT_DECIMALS): number =>
    fromMinorUnits(Math.abs(toMinorUnits(a, decimals)), decimals);

export const sumMoney = (
    values: readonly (number | string | null | undefined)[],
    decimals = DEFAULT_DECIMALS
): number => {
    let totalMinor = 0;
    for (const v of values) {
        totalMinor += toMinorUnits(v, decimals);
    }
    return fromMinorUnits(totalMinor, decimals);
};

export const moneyEquals = (a: number, b: number, decimals = DEFAULT_DECIMALS): boolean =>
    toMinorUnits(a, decimals) === toMinorUnits(b, decimals);

/**
 * Splits `totalAmount` equally across `count` participants in integer minor units,
 * distributing any 1-unit remainder across the earliest participants so the sum
 * matches `totalAmount` exactly.
 */
export const splitEqually = (
    totalAmount: number,
    count: number,
    decimals = DEFAULT_DECIMALS
): number[] => {
    if (count <= 0 || !Number.isInteger(count)) return [];
    const totalMinor = toMinorUnits(totalAmount, decimals);
    const sign = totalMinor < 0 ? -1 : 1;
    const absTotalMinor = Math.abs(totalMinor);
    const baseMinor = Math.floor(absTotalMinor / count);
    const remainder = absTotalMinor - baseMinor * count;

    const shares: number[] = [];
    for (let i = 0; i < count; i++) {
        const minor = (baseMinor + (i < remainder ? 1 : 0)) * sign;
        shares.push(fromMinorUnits(minor, decimals));
    }
    return shares;
};
