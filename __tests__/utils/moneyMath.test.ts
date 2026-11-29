import {
    absMoney,
    addMoney,
    fromMinorUnits,
    moneyEquals,
    roundMoney,
    splitEqually,
    subMoney,
    sumMoney,
    toMinorUnits,
} from '../../src/utils/moneyMath';

describe('moneyMath fixed-point minor-unit arithmetic', () => {
    it('eliminates IEEE-754 floating point addition/subtraction drift', () => {
        expect(0.1 + 0.2).not.toBe(0.3);
        expect(addMoney(0.1, 0.2)).toBe(0.3);
        expect(subMoney(1.0, 0.9)).toBe(0.1);
        expect(sumMoney([0.1, 0.2, 0.3, 0.4, 19.99])).toBe(20.99);
    });

    it('handles rounding and edge inputs safely', () => {
        expect(toMinorUnits(19.99)).toBe(1999);
        expect(toMinorUnits(-19.99)).toBe(-1999);
        expect(toMinorUnits('12.345')).toBe(1235);
        expect(toMinorUnits(null)).toBe(0);
        expect(toMinorUnits(NaN)).toBe(0);
        expect(fromMinorUnits(1999)).toBe(19.99);
        expect(roundMoney(1.005)).toBe(1.01);
        expect(absMoney(-42.55)).toBe(42.55);
        expect(moneyEquals(0.1 + 0.2, 0.3)).toBe(true);
    });

    it('distributes odd-cent equal splits accurately without losing pennies', () => {
        const split3 = splitEqually(100, 3);
        expect(split3).toEqual([33.34, 33.33, 33.33]);
        expect(sumMoney(split3)).toBe(100);

        const split4 = splitEqually(10.02, 4);
        expect(split4).toEqual([2.51, 2.51, 2.5, 2.5]);
        expect(sumMoney(split4)).toBe(10.02);

        const negativeSplit = splitEqually(-100, 3);
        expect(negativeSplit).toEqual([-33.34, -33.33, -33.33]);
        expect(sumMoney(negativeSplit)).toBe(-100);

        expect(splitEqually(100, 0)).toEqual([]);
    });
});
