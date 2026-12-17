/**
 * allocation.test.js
 *
 * Who gets how much: first the calculation by itself, with plain numbers, then how a settlement uses it.
 */

import { Bowyer, Brewery, CharcoalKiln, Farm, Housing, LumberjacksHut, Stonecutters, Tavern, Toolmaker } from './building';
import { groupIntoRounds, shareOut } from './allocation';
import { Resources } from './resource';
import { Variable } from '../variable/variable';
import { demandFrom, makeStorage, makeVillage, makeWorkshop, nextDay, seededRandom, setUpEnvironment, setValue, supplyTo } from './resourceTestHelpers';

setUpEnvironment();

/** A user from { food: 2 }, a product like { beer: 5 }, and a priority */
function makeUser(needs, product, priority = 1) {
    const toList = amounts => Object.entries(amounts).map(([resource, amount]) => ({ resource, amount }));
    return { priority, needs: toList(needs), makes: product ? toList(product)[0] : null };
}

function share(stock, users) {
    const shares = shareOut(new Map(Object.entries(stock)), groupIntoRounds(users));
    return users.map(user => shares.get(user));
}
const proportions = (stock, users) => share(stock, users).map(({ proportion }) => proportion);

function expectClose(actual, expected) {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 9));
}

describe('rounds', () => {
    const farm = makeUser({}, { food: 5 });
    const brewery = makeUser({ food: 1 }, { beer: 5 });
    const tavern = makeUser({ food: 1, beer: 1 }, { fun: 10 });
    const people = makeUser({ food: 1 }, null, 2);
    const market = makeUser({ food: 1 }, null, 3);

    test('producers before consumers, then citizens, then the market', () => {
        expect(groupIntoRounds([market, tavern, people, brewery, farm])).toEqual([[farm], [brewery], [tavern], [people], [market]]);
    });
    test('who needs nothing from each other is in the same round', () => {
        const bowyer = makeUser({ wood: 1 }, { bows: 1 });
        const kiln = makeUser({ wood: 1 }, { coal: 1 });
        const hut = makeUser({}, { wood: 1 });
        expect(groupIntoRounds([bowyer, kiln, hut])).toEqual([[hut], [bowyer, kiln]]);
    });
    test('without its producer, a building goes as early as it can', () => {
        expect(groupIntoRounds([tavern])).toEqual([[tavern]]);
    });
    test('nobody can need their own product', () => {
        const chicken = makeUser({ egg: 1 }, { chicken: 1 });
        const egg = makeUser({ chicken: 1 }, { egg: 1 });
        expect(() => groupIntoRounds([chicken, egg])).toThrow();
    });
});

describe('sharing within a round', () => {
    test.each([
        ['enough for all', { wood: 10 }, [{ wood: 4 }, { wood: 6 }], [1, 1]],
        ['too little: the same proportion for all, not the same amount', { wood: 5 }, [{ wood: 8 }, { wood: 2 }], [0.5, 0.5]],
        ['nothing', { wood: 0 }, [{ wood: 8 }, { wood: 2 }], [0, 0]],
        ['not in stock at all', {}, [{ wood: 8 }], [0]],
        ['wanting nothing counts as 0%, and takes nothing from others', { wood: 4 }, [{ wood: 0 }, { wood: 4 }], [0, 1]],
        ['wanting nothing of one of two', { wood: 4 }, [{ wood: 4, stone: 0 }], [1]],
        ['the scarcest of two inputs decides', { wood: 5, stone: 2 }, [{ wood: 10, stone: 10 }], [0.2]],
        // The first stops at 20% for lack of stone, so it only takes 2 wood. The other gets 6 of its 8
        ['what one can\'t use goes to the others', { wood: 8, stone: 2 }, [{ wood: 10, stone: 10 }, { wood: 8 }], [0.2, 0.75]],
        // Iron runs out at 10%. Until then they use 2 stone, so 1.5 is left, which lasts 15% longer for the second
        ['one after the other stops', { iron: 1, stone: 3.5, wood: 10 }, [{ iron: 10, stone: 10 }, { stone: 10, wood: 10 }, { wood: 5 }], [0.1, 0.25, 1]],
    ])('%s', (_, stock, needs, expected) => {
        const users = needs.map(need => makeUser(need));
        expectClose(proportions(stock, users), expected);
        expectClose(proportions(stock, [...users].reverse()), [...expected].reverse());
    });

    test('for each need it says what there was, what all wanted, and which is the scarce one', () => {
        const [first, second] = share({ wood: 8, stone: 2 }, [makeUser({ wood: 10, stone: 10 }), makeUser({ wood: 8 })]);
        expect(first.needs).toEqual([
            { available: 8, wanted: 18, proportion: 0.75 }, // It could have had 75% of the wood
            { available: 2, wanted: 10, proportion: 0.2 },
        ]);
        expect(second.needs).toEqual([{ available: 8, wanted: 18, proportion: 0.75 }]);
    });
});

describe('from one round to the next', () => {
    const farm = makeUser({}, { food: 2 });
    const brewery = makeUser({ food: 2 }, { beer: 10 });
    const tavern = makeUser({ food: 4, beer: 4 }, { fun: 40 });
    const people = makeUser({ food: 10, beer: 10 }, null, 2);
    const merchant = makeUser({ beer: 1 }, null, 3);

    test('what is made can be used the same day, and producers get scarce inputs first', () => {
        // 3 food: 2 for the brewery, 1 for the tavern (25%), which needs 1 beer, 0 for the people
        expectClose(proportions({ food: 1 }, [people, tavern, merchant, brewery, farm]), [0, 0.25, 1, 1, 1]);
    });
    test('a producer that gets half of its input makes half of its product', () => {
        expectClose(proportions({ food: 1 }, [brewery, merchant, makeUser({ beer: 8 }, null, 2)]), [0.5, 0, 0.625]);
    });
});

describe('random chains', () => {
    const RESOURCES = ['a', 'b', 'c', 'd', 'e', 'f'];

    function makeRandomCase(random) {
        const pickAmount = () => (random() < 0.2 ? 0 : random() * 20);
        const users = [...Array(12)].map(() => {
            // Only uses what comes earlier in the alphabet, so that there are no circles
            const product = Math.floor(random() * RESOURCES.length);
            const isBuilding = random() < 0.7;
            const needs = Object.fromEntries(RESOURCES.filter((_, i) => (!isBuilding || i < product) && random() < 0.4).map(name => [name, pickAmount()]));
            return makeUser(needs, isBuilding ? { [RESOURCES[product]]: pickAmount() } : null, isBuilding ? 1 : 2 + Math.floor(random() * 2));
        });
        return { stock: Object.fromEntries(RESOURCES.map(name => [name, pickAmount()])), users };
    }

    test.each([...Array(200).keys()])('%d', seed => {
        const random = seededRandom(seed);
        const { stock, users } = makeRandomCase(random);
        const shares = share(stock, users);

        // No negatives, and nobody gets more than they need
        shares.forEach(({ proportion }) => {
            expect(proportion).toBeGreaterThanOrEqual(0);
            expect(proportion).toBeLessThanOrEqual(1);
        });

        // Nothing is handed out that isn't there
        const left = {};
        RESOURCES.forEach(name => {
            const sum = values => values.reduce((total, value) => total + value, 0);
            const made = sum(users.map(({ makes }, i) => (makes && makes.resource === name ? makes.amount * shares[i].proportion : 0)));
            const taken = sum(users.map(({ needs }, i) => sum(needs.filter(need => need.resource === name).map(need => need.amount * shares[i].proportion))));
            left[name] = stock[name] + made - taken;
            expect(left[name]).toBeGreaterThan(-1e-9);
        });

        // Nobody is short while there is enough for them: one of their needs had run out
        users.forEach(({ needs }, i) => {
            const real = needs.filter(need => need.amount > 0);
            if (real.length === 0 || shares[i].proportion > 1 - 1e-9) return;
            expect(Math.min(...shares[i].needs.filter((_, j) => needs[j].amount > 0).map(need => need.proportion))).toBeCloseTo(shares[i].proportion, 9);
            expect(real.some(({ amount, resource }) => {
                const need = shares[i].needs[needs.findIndex(other => other.resource === resource)];
                return need.wanted > need.available - 1e-9 && amount > 0;
            })).toBe(true);
        });

        // The order doesn't matter
        const order = users.map((_, i) => i).sort(() => random() - 0.5);
        const shuffled = share(stock, order.map(i => users[i]));
        order.forEach((original, i) => expect(shuffled[i].proportion).toBeCloseTo(shares[original].proportion, 9));
    });
});

describe('in a settlement', () => {
    const { beer, food, stone, wood } = Resources;

    test('everything fits together after it has settled, also if tools make the toolmakers more productive', () => {
        const village = makeVillage({
            population: 60, sizes: { [Farm.name]: 12, [Housing.name]: 8, [Toolmaker.name]: 2 }, freezePopulation: true,
            workers: { [Farm.name]: 40, [Toolmaker.name]: 2, [LumberjacksHut.name]: 4 }, stock: { food: 500, coal: 300, wood: 1, stone: 1 },
        });
        nextDay(village);
        const { allocator } = village.storage(food);
        const writeShares = jest.spyOn(allocator, 'writeShares');
        [1, 4, 0, 3].forEach(workers => {
            writeShares.mockClear();
            village.building(Toolmaker).setNewFilledJobs(workers);
            expect(writeShares.mock.calls.length).toBeLessThan(15);
            // Another pass changes nothing
            const before = allocator.users.map(user => user.proportion.currentValue);
            allocator.lastInputs = null;
            allocator.update();
            expectClose(allocator.users.map(user => user.proportion.currentValue), before);
        });
    });

    test('a loop that never settles stops after a while', () => {
        const { storage, buildings: [kiln] } = makeWorkshop({ buildings: [[CharcoalKiln, 5]], stock: { wood: 100 } });
        const supply = supplyTo(storage(wood), 0);
        kiln.totalProduction.subscribe(() => setValue(supply, supply.currentValue ? 0 : 1));
        kiln.totalProduction.subscribe(() => setValue(kiln.efficiency, kiln.efficiency.currentValue === 1 ? 2 : 1));
        expect(() => kiln.setNewFilledJobs(4)).not.toThrow();
        expect(Number.isFinite(storage(wood).amount.currentValue)).toBe(true);
    });

    test.each([10, 11])('a need that never settles (starting at %d) does not use more than there is', start => {
        const { storage, clock } = makeStorage({ startingAmount: 8 });
        const wanted = new Variable({ name: 'wanted', startingValue: start });
        const { proportion, taken } = storage.addDemand('test', wanted);
        // Like people who leave when there is too little food for 11, and come when there is enough for 10
        const react = () => setValue(wanted, proportion.currentValue < 0.75 ? 10 : 11);
        proportion.subscribe(react);
        react();
        storage.updateDemands();
        expect(taken.currentValue).toBeGreaterThan(7);
        expect(taken.currentValue).toBeLessThanOrEqual(8);
        const left = 8 - taken.currentValue;
        clock.forceTick();
        expect(storage.amount.baseValue).toBeCloseTo(left);
        expect(taken.currentValue).toBeLessThanOrEqual(left);
    });

    test('setting a stock directly shares it out', () => {
        const { storage } = makeWorkshop({ buildings: [] });
        const demand = demandFrom(storage(wood), 10);
        setValue(storage(wood).amount, 4);
        expect(demand.received).toBeCloseTo(4);
    });

    /** The tooltip of a Variable as VariableComponent shows it: a list of lines, with the Variables in it as `name: value` */
    const readTooltip = variable => variable.abridgedExplanations.map(line => (line.variable
        ? `${line.textPriority ? line.text : line.type} [${line.variable.name}: ${Math.round(line.variable.currentValue * 100) / 100}]` : line.text || line));

    test('tooltips lead from a building to everyone who wants its input', () => {
        const { buildings: [kiln, , cutter] } = makeWorkshop({
            buildings: [[CharcoalKiln, 5], [LumberjacksHut, 2], [Stonecutters, 5], [Bowyer, 5]], stock: { wood: 4, stone: 3 },
        });
        // Stonecutters stop at 30% for lack of stone and take 3 wood. The kiln and the bowyer share the other 3
        const [kilnWood] = kiln.resourceUser.needs;
        expect(readTooltip(kilnWood.proportion)).toEqual([
            'There is [wood left for charcoal kiln: 6]',
            'Shared evenly by all who want it now [wood wanted at the same time: 15.5]',
            'Some of them lack something else, which leaves more for the rest',
        ]);
        expect(readTooltip(kilnWood.available)).toEqual(['Start of the day: 4', "addition [lumberjack's hut production: 2]"]);
        expect(readTooltip(kilnWood.wanted)).toEqual([
            'init base value: 0',
            'addition [wood demand from charcoal kiln: 4.5]', "addition [wood demand from stonecutter's workshop: 10]", 'addition [wood demand from bowyer: 1]',
        ]);
        expect(readTooltip(cutter.resourceUser.needs.find(need => need.storage.resource === stone).proportion)).toEqual([
            "There is [stone left for stonecutter's workshop: 3]", "Needed [stone demand from stonecutter's workshop: 10]",
        ]);
    });

    test('tooltips say who went first', () => {
        const { buildings: [tavern] , storage } = makeWorkshop({ buildings: [[Tavern, 1], [Brewery, 1]], stock: { food: 3 } });
        const [tavernFood, tavernBeer] = tavern.resourceUser.needs;
        expect(readTooltip(tavernFood.available)).toEqual(['Start of the day: 3', 'subtraction [brewery demand: 0.8]']);
        expect(readTooltip(tavernBeer.available)).toEqual(['Start of the day: 0', 'addition [brewery production: 4]']);
        // Still 3 food, but another reason
        storage(food).oneOffDemand(1, 'test');
        supplyTo(storage(food), 1);
        expect(tavernFood.available.currentValue).toBeCloseTo(2.2);
        expect(readTooltip(tavernFood.available)[0]).toBe('Start of the day: 2');
        expect(storage(beer).amount.currentValue).toBeGreaterThan(0);
    });
});
