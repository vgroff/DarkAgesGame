/**
 * rolling.test.js
 *
 * Dice rolls. The player sees the result of getProbabilities(), so rollSuccess() must really have those chances.
 */

import {
    chooseRandomly, failureText, getProbabilities, majorFailureText, majorSuccessText, rollSuccess, successText, successToNumber,
    successToQualityText, successToTruthy,
} from './rolling';
import { knownBug, withSeededRandom } from './settlement/resourceTestHelpers';

const RESULTS = [majorSuccessText, successText, failureText, majorFailureText]; // From best to worst
const CHANCES = [0, 0.15, 0.5, 0.7, 1];
const getExpected = (...args) => {
    const { majorSuccessText: majorSuccess, successText: success, failureText: failure, majorFailureText: majorFailure } = getProbabilities(...args);
    return [majorSuccess, success, failure, majorFailure];
};
const toProportions = rolls => RESULTS.map(result => rolls.filter(roll => roll === result).length / rolls.length);

/** The exact chances: the proportion of all numbers from 0 to 1 that give each result, accurate to 1/n for each */
function measure(successChance, majorModifier, n = 20000) {
    const random = jest.spyOn(Math, 'random');
    const proportions = toProportions([...Array(n).keys()].map(i => {
        random.mockReturnValue((i + 0.5) / n);
        return rollSuccess(successChance, majorModifier);
    }));
    random.mockRestore();
    return proportions;
}
const expectEqualChances = (actual, expected) => actual.forEach((chance, i) =>
    expect([RESULTS[i], Math.abs(chance - expected[i]) < 2e-4, chance, expected[i]]).toEqual([RESULTS[i], true, chance, expected[i]]));

describe('The chances', () => {
    test.each(CHANCES)('at a chance of success of %s are exactly those that the player is shown', chance => {
        [undefined, 0.1, 0.5].forEach(majorModifier => {
            const expected = getExpected(chance, majorModifier);
            expect(expected.reduce((a, b) => a + b)).toBeCloseTo(1);
            expect(expected[0] + expected[1]).toBeCloseTo(chance);
            expectEqualChances(measure(chance, majorModifier), expected);
        });
    });

    test('are also right when rolling many times', () => {
        const n = 20000;
        CHANCES.forEach(chance => {
            const rolls = withSeededRandom(1, () => [...Array(n)].map(() => rollSuccess(chance)));
            toProportions(rolls).forEach((proportion, i) => {
                const p = getExpected(chance)[i];
                expect(Math.abs(proportion - p)).toBeLessThanOrEqual(4 * Math.sqrt(p * (1 - p) / n)); // 4 standard deviations
            });
        });
    });

    test('outside 0 to 1 are shown as certain, and it is certain whether it succeeds', () => {
        [[1.5, 1], [-0.5, 0]].forEach(([chance, certain]) => {
            expect(getExpected(chance)).toEqual(getExpected(certain));
            const [majorSuccess, success] = measure(chance);
            expect(majorSuccess + success).toBe(certain);
        });
    });

    knownBug('a chance above 1 gives as many major successes as shown', () => {
        // Skills are added to a chance, so this happens: at 1.5 the player sees 33%, but it is 49.5%
        expectEqualChances(measure(1.5), getExpected(1.5));
    });
    knownBug('a chance below 0 gives as many major failures as shown', () => {
        expectEqualChances(measure(-0.5), getExpected(-0.5));
    });
});

describe('What a result means', () => {
    test('a better result is a higher number, the same amount above 0 as the opposite is below', () => {
        [undefined, 2, 3].forEach(majorModifier => {
            const numbers = RESULTS.map(result => successToNumber(result, majorModifier));
            numbers.slice(1).forEach((number, i) => expect(number).toBeLessThan(numbers[i]));
            expect(numbers[0]).toBe(-numbers[3]);
            expect(numbers[1]).toBe(-numbers[2]);
        });
        const [a, b, c, d] = RESULTS.map(result => successToNumber(result, 2));
        expect([a - b, b - c, c - d]).toEqual([2, 2, 2]); // "2 for linear behaviour"
    });

    test('a major success is a success and a major failure is a failure', () => {
        expect(RESULTS.map(successToTruthy)).toEqual([true, true, false, false]);
    });

    test('every result has its own quality, and anything else is an error', () => {
        expect(new Set(RESULTS.map(successToQualityText)).size).toBe(4);
        [successToNumber, successToQualityText, successToTruthy].forEach(convert => expect(() => convert('maybe')).toThrow());
    });
});

test('chooseRandomly gives each element the same chance, also the first and the last', () => {
    const list = ['a', 'b', 'c', 'd'];
    const chosen = withSeededRandom(1, () => [...Array(8000)].map(() => chooseRandomly(list)));
    list.forEach(item => {
        const proportion = chosen.filter(c => c === item).length / chosen.length;
        expect(Math.abs(proportion - 0.25)).toBeLessThan(0.02);
    });
    expect(chooseRandomly(['only'])).toBe('only');
});
