/**
 * resource.test.js
 *
 * ResourceStorage by itself, seen from the outside: what goes in, who gets how much, and what is left.
 *
 * Everything here is how it SHOULD work, so these tests must survive a rework of the resource system.
 * The odd behaviour of today is in resource_quirks.test.js.
 */

import { makeStorage, demandFrom, supplyTo, setValue, setUpEnvironment } from './resourceTestHelpers';

setUpEnvironment();

/** A storage with `stock` in it and a daily supply */
function storageWith({ stock = 0, supply = 0, ...props }) {
    const all = makeStorage(props);
    all.storage.oneOffSupply(stock, 'test');
    return { ...all, supply: supplyTo(all.storage, supply) };
}

describe('supply', () => {
    test.each([
        ['nothing', [], 0],
        ['one source', [5], 5],
        ['several sources', [5, 2.5, 0], 7.5],
    ])('%s', (_, supplies, total) => {
        const { storage, clock } = makeStorage();
        supplies.forEach(amount => supplyTo(storage, amount));
        expect(storage.amount.currentValue).toBeCloseTo(total);
        expect(storage.amount.baseValue).toBe(0);
        clock.forceTick();
        expect(storage.amount.baseValue).toBeCloseTo(total);
        clock.forceTick();
        expect(storage.amount.baseValue).toBeCloseTo(2 * total);
    });

    test('a source can change, and can be removed', () => {
        const { storage } = makeStorage();
        const [mine, farm] = [supplyTo(storage, 5), supplyTo(storage, 3)];
        setValue(mine, 6);
        expect(storage.amount.currentValue).toBeCloseTo(9);
        storage.removeSupply(mine);
        expect(storage.amount.currentValue).toBeCloseTo(3);
        setValue(mine, 100);
        expect(storage.amount.currentValue).toBeCloseTo(3);
        setValue(farm, 4);
        expect(storage.amount.currentValue).toBeCloseTo(4);
    });
});

describe('sharing between demands', () => {
    // Each demand: [amount wanted, priority]. Lower priority numbers go first, then the one that was added first.
    test.each([
        ['nothing available', 0, 0, [[5, 1]], [0]],
        ['more than enough stock', 100, 0, [[5, 1], [7, 2]], [5, 7]],
        ['today\'s supply counts as well', 4, 6, [[8, 1]], [8]],
        ['supply alone', 0, 6, [[8, 1]], [6]],
        ['exactly enough', 7, 5, [[5, 1], [7, 2]], [5, 7]],
        ['just too little', 11.99, 0, [[5, 1], [7, 2]], [5, 6.99]],
        ['the first uses exactly everything', 5, 0, [[5, 1], [7, 2]], [5, 0]],
        ['not even enough for the first', 3, 0, [[5, 1], [7, 2], [1, 3]], [3, 0, 0]],
        ['the last one gets what is left', 10, 0, [[4, 1], [4, 2], [4, 3]], [4, 4, 2]],
        ['priority matters, not the order of adding', 10, 0, [[8, 3], [8, 1], [8, 2]], [0, 8, 2]],
        ['equal priority: the first one added goes first', 10, 0, [[8, 2], [8, 2], [8, 2]], [8, 2, 0]],
        ['equal and other priorities', 10, 0, [[4, 2], [4, 2], [4, 1]], [4, 2, 4]],
        ['wanting nothing leaves everything for others', 10, 0, [[0, 1], [12, 2]], [0, 10]],
        ['fractions', 0.5, 0.25, [[0.5, 1], [0.5, 1]], [0.5, 0.25]],
    ])('%s', (_, stock, supply, demands, expected) => {
        const { storage, clock } = storageWith({ stock, supply });
        const all = demands.map(([amount, priority]) => demandFrom(storage, amount, { priority }));
        const received = all.map(demand => demand.received);
        received.forEach((amount, i) => expect(amount).toBeCloseTo(expected[i]));
        const left = stock + supply - expected.reduce((sum, amount) => sum + amount, 0);
        expect(storage.amount.currentValue).toBeCloseTo(left);
        clock.forceTick();
        expect(storage.amount.baseValue).toBeCloseTo(left);
    });

    test('a demand can ask for only part of its amount', () => {
        const { storage } = storageWith({ stock: 10 });
        const half = demandFrom(storage, 12, { desired: 0.5 });
        const other = demandFrom(storage, 12, { priority: 2 });
        expect([half.received, other.received]).toEqual([6, 4]);
        setValue(half.desiredProp, 0);
        expect([half.received, other.received]).toEqual([0, 10]);
        setValue(half.desiredProp, 1);
        expect([half.received, other.received]).toEqual([10, 0]);
    });

    test('what a demand could get is worked out from what those before it left', () => {
        const { storage } = storageWith({ stock: 10 });
        // Buildings use this: the first wants little because of another input, but could get everything
        const first = demandFrom(storage, 8, { desired: 0.25 });
        const second = demandFrom(storage, 16);
        expect([first.possible, second.possible]).toEqual([1, 0.5]);
        expect([first.received, second.received]).toEqual([2, 8]);
    });
});

describe('changes are passed on immediately', () => {
    let storage, first, second, supply;
    beforeEach(() => {
        ({ storage, supply } = storageWith({ stock: 6, supply: 4 }));
        first = demandFrom(storage, 8, { priority: 1 });
        second = demandFrom(storage, 8, { priority: 2 });
    });
    const received = () => [first.received, second.received];

    test.each([
        ['less supply', () => setValue(supply, 1), [7, 0]],
        ['more supply', () => setValue(supply, 20), [8, 8]],
        ['the source is gone', () => storage.removeSupply(supply), [6, 0]],
        ['a one-off purchase', () => storage.oneOffDemand(5, 'test'), [5, 0]],
        ['a one-off delivery', () => storage.oneOffSupply(5, 'test'), [8, 7]],
        ['the first wants less', () => setValue(first.total, 3), [3, 7]],
        ['the first wants more', () => setValue(first.total, 9), [9, 1]],
        ['the first wants nothing', () => setValue(first.total, 0), [0, 8]],
        ['the second wants more', () => setValue(second.total, 50), [8, 2]],
        ['the first is removed', () => first.remove(), [8, 8]],
        ['the second is removed', () => second.remove(), [8, 2]],
        ['someone goes first', () => demandFrom(storage, 5, { priority: 0 }), [5, 0]],
        ['someone goes last', () => demandFrom(storage, 5, { priority: 3 }), [8, 2]],
    ])('%s', (name, change, expected) => {
        expect(received()).toEqual([8, 2]);
        change();
        // A removed demand keeps its last value, so look at the other one
        if (name !== 'the first is removed') expect(first.received).toBeCloseTo(expected[0]);
        if (name !== 'the second is removed') expect(second.received).toBeCloseTo(expected[1]);
    });

    test('a removed demand no longer uses anything, also if it changes', () => {
        first.remove();
        expect(storage.amount.currentValue).toBeCloseTo(2);
        setValue(first.total, 10);
        expect(storage.amount.currentValue).toBeCloseTo(2);
        second.remove();
        expect(storage.amount.currentValue).toBeCloseTo(10);
    });

    test('going back and forth ends where it started', () => {
        for (let i = 0; i < 20; i++) {
            setValue(supply, 20);
            setValue(first.total, 1);
            setValue(supply, 4);
            setValue(first.total, 8);
        }
        expect(received()).toEqual([8, 2]);
        expect(storage.amount.currentValue).toBeCloseTo(0);
    });

    test('a new day shares out the new stock', () => {
        const { clock, storage: other } = storageWith({ stock: 10, supply: 2 });
        const demand = demandFrom(other, 8);
        const days = [0, 1, 2, 3].map(() => {
            const day = [other.amount.baseValue, demand.received];
            clock.forceTick();
            return day;
        });
        expect(days).toEqual([[10, 8], [4, 6], [0, 2], [0, 2]]);
    });
});

describe('storage limit', () => {
    test.each([
        ['room left', 80, 10, 0, 90, 0],
        ['exactly full', 80, 20, 0, 100, 0],
        ['too much', 80, 50, 0, 100, 30],
        ['was already full', 100, 5, 0, 100, 5],
        ['full, but more is used than made', 100, 5, 20, 85, 0],
        ['used first, then stored', 100, 50, 30, 100, 20],
    ])('%s', (_, stock, supply, demand, after, overflow) => {
        const { storage, clock } = storageWith({ stock, supply, storageMultiplier: 100 });
        const user = demandFrom(storage, demand);
        expect(user.received).toBeCloseTo(demand);
        expect(storage.amount.currentValue).toBeCloseTo(after);
        expect(storage.expectedExcess.currentValue).toBeCloseTo(overflow);
        clock.forceTick();
        expect(storage.amount.baseValue).toBeCloseTo(after);
    });

    test('today\'s supply can be used even if it would not have fitted', () => {
        const { storage } = storageWith({ stock: 100, supply: 50, storageMultiplier: 100 });
        expect(demandFrom(storage, 150).received).toBeCloseTo(150);
    });

    test('grows with the size of the storage building', () => {
        const { storage, size, clock } = storageWith({ stock: 100, supply: 30, storageMultiplier: 100 });
        expect(storage.expectedExcess.currentValue).toBeCloseTo(30);
        setValue(size, 2);
        expect(storage.totalStorage.currentValue).toBe(200);
        expect(storage.expectedExcess.currentValue).toBeCloseTo(0);
        clock.forceTick();
        expect(storage.amount.baseValue).toBeCloseTo(130);
    });

    test('there is none for resources without a storage multiplier', () => {
        const { storage, clock } = storageWith({ supply: 1e6, storageMultiplier: null });
        clock.forceTick();
        expect(storage.amount.baseValue).toBe(1e6);
        expect(storage.expectedExcess.currentValue).toBe(0);
    });

    test('overflow follows supply and demand without waiting for a tick', () => {
        const { storage, supply } = storageWith({ stock: 100, supply: 10, storageMultiplier: 100 });
        setValue(supply, 20);
        expect(storage.expectedExcess.currentValue).toBeCloseTo(20);
        const demand = demandFrom(storage, 5);
        expect(storage.expectedExcess.currentValue).toBeCloseTo(15);
        demand.remove();
        setValue(supply, 0);
        expect(storage.expectedExcess.currentValue).toBe(0);
    });
});

describe('one-off changes', () => {
    test.each([
        ['part of the stock', 4, 4, 6],
        ['everything', 10, 10, 0],
        ['more than there is: takes what there is', 25, 10, 0],
        ['nothing', 0, 0, 10],
    ])('taking %s', (_, amount, taken, left) => {
        const { storage } = storageWith({ stock: 10 });
        expect(storage.oneOffDemand(amount, 'test')).toBe(taken);
        expect(storage.amount.baseValue).toBe(left);
    });

    test('a delivery can not go over the storage limit', () => {
        const { storage } = storageWith({ stock: 95, storageMultiplier: 100 });
        storage.oneOffSupply(50, 'test');
        expect(storage.amount.baseValue).toBe(100);
    });
});

describe('resources that do not accumulate', () => {
    test('only today\'s supply is shared out, and nothing is kept', () => {
        const { storage, clock, supply } = storageWith({ supply: 10, cumulates: false, storageMultiplier: null });
        const [first, second] = [demandFrom(storage, 4), demandFrom(storage, 4, { priority: 2 })];
        for (let day = 0; day < 3; day++) {
            expect([first.received, second.received, storage.amount.currentValue]).toEqual([4, 4, 2]);
            clock.forceTick();
        }
        setValue(supply, 5);
        expect([first.received, second.received, storage.amount.currentValue]).toEqual([4, 1, 0]);
        expect(storage.expectedExcess.currentValue).toBe(0);
    });

    test('can not be paid with', () => {
        const { storage } = storageWith({ supply: 10, cumulates: false });
        expect(() => storage.oneOffDemand(1, 'test')).toThrow();
    });
});
