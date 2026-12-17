/**
 * production.test.js
 *
 * Real buildings working together on shared storages, without a settlement around them (see makeWorkshop).
 * Productivity is 1 everywhere, so the amounts can be worked out by hand from the building definitions.
 *
 * Everything here is how it SHOULD work, so these tests must survive a rework of the resource system.
 * The odd behaviour of today is in resource_quirks.test.js.
 */

import {
    Apothecary, Bowyer, Brewery, CharcoalKiln, Farm, Housing, LumberjacksHut, Quarry, Stonecutters, Tavern, Toolmaker, WeaponMaker,
} from './building';
import { Resources } from './resource';
import { demandFrom, inputsTaken, inputsUsed, makeWorkshop, setUpEnvironment, setValue } from './resourceTestHelpers';

setUpEnvironment();

const { beer, coal, entertainment, food, iron, ironTools, mudHuts, stone, stoneBricks, wood, woodenHuts } = Resources;
const PLENTY = { food: 1000, coal: 1000, wood: 1000, stone: 1000, stoneBricks: 1000, iron: 1000, beer: 1000, labourTime: 10000 };

const made = building => building.totalProduction.currentValue;

/** Nobody makes something out of nothing, or takes what they don't use */
function expectNoWaste(buildings) {
    buildings.forEach(building => {
        const [taken, used] = [inputsTaken(building), inputsUsed(building)];
        Object.keys(used).forEach(name => expect(taken[name]).toBeCloseTo(used[name]));
    });
}

describe('one building', () => {
    test.each([
        ['farm', Farm, 4, 4],
        ['apothecary', Apothecary, 2, 24],
        ['brewery', Brewery, 3, 12],
        ['tavern', Tavern, 1, 40],
        ['charcoal kiln', CharcoalKiln, 2, 6],
        ["stonecutter's workshop", Stonecutters, 3, 3],
        ['toolmaker', Toolmaker, 1, 20],
        ['nobody works there', Brewery, 0, 0],
    ])('%s with enough of everything', (_, BuildingClass, workers, output) => {
        const { buildings: [building] } = makeWorkshop({ buildings: [[BuildingClass, workers]], stock: PLENTY });
        expect(made(building)).toBeCloseTo(output);
        expect(building.alerts).toEqual([]);
        expectNoWaste([building]);
    });

    // The scarcest input decides, and the building takes no more of the others than it can use.
    // 5 stonecutters make up to 5 bricks, each from 2 stone and 2 wood.
    test.each([
        ['enough of both', 10, 10, 5, 0, 0],
        ['too little stone', 4, 10, 2, 0, 6],
        ['too little wood', 10, 4, 2, 6, 0],
        ['too little of both', 3, 4, 1.5, 0, 1],
        ['no stone', 0, 10, 0, 0, 10],
        ['no wood', 10, 0, 0, 10, 0],
        ['nothing', 0, 0, 0, 0, 0],
        ['only just too little', 9.99, 10, 4.995, 0, 0.01],
    ])('two inputs: %s', (_, stoneStock, woodStock, bricks, stoneLeft, woodLeft) => {
        const { buildings: [workshop], expected } = makeWorkshop({ buildings: [[Stonecutters, 5]], stock: { stone: stoneStock, wood: woodStock } });
        expect(made(workshop)).toBeCloseTo(bricks);
        expect(expected(stoneBricks)).toBeCloseTo(bricks);
        expect(expected(stone)).toBeCloseTo(stoneLeft);
        expect(expected(wood)).toBeCloseTo(woodLeft);
        expectNoWaste([workshop]);
        expect(workshop.alerts).toHaveLength(bricks < 4.99 ? 1 : 0);
    });

    test('three inputs, of which each is the scarcest once', () => {
        // 5 workers make 100 tools, from 5 iron, 10 coal and 5 wood
        const { buildings: [smith], storages, storage } = makeWorkshop({ buildings: [[Toolmaker, 5]], stock: PLENTY });
        smith.upgrade(storages);
        smith.upgrade(storages, true);
        expect(smith.outputResource).toBe(ironTools);
        [[iron, 1, 20], [coal, 1, 10], [wood, 0.5, 10]].forEach(([resource, amount, output]) => {
            const supply = storage(resource);
            const { baseValue } = supply.amount;
            supply.oneOffDemand(baseValue - amount, 'test');
            expect(made(smith)).toBeCloseTo(output);
            expectNoWaste([smith]);
            supply.oneOffSupply(baseValue - amount, 'test');
            expect(made(smith)).toBeCloseTo(100);
        });
    });

    test('changing the workers changes what goes in and comes out', () => {
        const { buildings: [kiln], expected } = makeWorkshop({ buildings: [[CharcoalKiln, 4]], stock: { wood: 100 } });
        [[4, 12], [0, 0], [10, 30], [1, 3]].forEach(([workers, output]) => {
            kiln.setNewFilledJobs(workers);
            expect(expected(coal)).toBeCloseTo(output);
            expect(expected(wood)).toBeCloseTo(100 - 0.3 * output);
        });
    });

    test('a smaller building loses the workers that no longer fit, and with size 0 it stops', () => {
        const { buildings: [kiln], expected } = makeWorkshop({ buildings: [[CharcoalKiln, 6]], stock: { wood: 100 } });
        [[2, 6], [1, 3], [0, 0]].forEach(([size, workers]) => {
            kiln.forceNewSize(size);
            expect(kiln.filledJobs.currentValue).toBe(workers);
            expect(made(kiln)).toBeCloseTo(3 * workers);
            expect(expected(wood)).toBeCloseTo(100 - 0.9 * workers);
        });
        kiln.demolish();
        expect(kiln.size.currentValue).toBe(0);
        expect(kiln.alerts).toEqual([]);
    });

    test('works more efficiently: less input, same output', () => {
        const { buildings: [kiln], expected } = makeWorkshop({ buildings: [[CharcoalKiln, 4]], stock: { wood: 100 } });
        setValue(kiln.efficiency, 1.5);
        expect(made(kiln)).toBeCloseTo(12);
        expect(expected(wood)).toBeCloseTo(97.6);
        expectNoWaste([kiln]);
    });

    test('works more productively: more input, more output', () => {
        const { buildings: [kiln], expected } = makeWorkshop({ buildings: [[CharcoalKiln, 4]], stock: { wood: 100 } });
        setValue(kiln.productivity, 1.5);
        expect(made(kiln)).toBeCloseTo(18);
        expect(expected(wood)).toBeCloseTo(94.6);
        expectNoWaste([kiln]);
    });

    test('housing needs no workers', () => {
        const { buildings: [huts], expected, clock } = makeWorkshop({ buildings: [[Housing, 0]] });
        expect(expected(mudHuts)).toBe(100);
        huts.forceNewSize(3);
        expect(expected(mudHuts)).toBe(30);
        clock.forceTick();
        expect(expected(mudHuts)).toBe(30);
    });
});

describe('production chains', () => {
    test('what is made today can be used today', () => {
        const { buildings, expected } = makeWorkshop({ buildings: [[LumberjacksHut, 4], [Quarry, 2], [Stonecutters, 5]] });
        expect(made(buildings[2])).toBeCloseTo(1); // 2 stone, 2 wood
        expect(expected(stone)).toBeCloseTo(0);
        expect(expected(wood)).toBeCloseTo(2);
        expectNoWaste(buildings);
    });

    test('more at the start of the chain reaches the end', () => {
        const { buildings: [farm, brewery, tavern], expected } = makeWorkshop({ buildings: [[Farm, 0], [Brewery, 1], [Tavern, 1]] });
        // The brewery uses up to 0.8 food for 4 beer, the tavern up to 4 food and 4 beer
        [[0, 0, 0], [1, 4, 2], [3, 4, 22], [5, 4, 40], [10, 4, 40]].forEach(([farmers, beerMade, fun]) => {
            farm.setNewFilledJobs(farmers);
            expect(made(brewery)).toBeCloseTo(beerMade);
            expect(made(tavern)).toBeCloseTo(fun);
            expect(expected(entertainment)).toBeCloseTo(fun);
            expect(expected(food)).toBeCloseTo(Math.max(0, farmers - 4.8));
            expect(expected(beer)).toBeCloseTo(beerMade - fun / 10);
            expectNoWaste([brewery, tavern]);
        });
    });

    test('buildings that want the same share it evenly, and what one can\'t use goes to the others', () => {
        const { buildings, expected } = makeWorkshop({
            buildings: [[Stonecutters, 5], [CharcoalKiln, 5], [Bowyer, 5]], stock: { stone: 3, wood: 6 },
        });
        // 1.5 bricks take 3 wood. The kiln and the bowyer want 4.5 and 1 of the other 3, so they get 3 / 5.5 of that
        [1.5, 15 * 3 / 5.5, 5 * 3 / 5.5].forEach((amount, i) => expect(made(buildings[i])).toBeCloseTo(amount));
        expect(expected(stone)).toBeCloseTo(0);
        expect(expected(wood)).toBeCloseTo(0);
        expectNoWaste(buildings);
    });

    test('buildings go before others who want the same', () => {
        const { storage, buildings: [kiln] } = makeWorkshop({ buildings: [[CharcoalKiln, 5]], stock: { wood: 6 } });
        const citizens = demandFrom(storage(wood), 10, { priority: 2 });
        expect(made(kiln)).toBeCloseTo(15);
        expect(citizens.received).toBeCloseTo(1.5);
        kiln.setNewFilledJobs(0);
        expect(citizens.received).toBeCloseTo(6);
    });

    test('runs for days on a limited stock of the last input, and stops when it is gone', () => {
        // Coal is banked before wood, so this one was never affected by the order of the storages
        const { buildings: [kiln], stock, clock } = makeWorkshop({ buildings: [[CharcoalKiln, 10]], stock: { wood: 21 } });
        const days = [0, 1, 2, 3, 4].map(() => {
            clock.forceTick();
            return [stock(wood), stock(coal)];
        });
        [[12, 30], [3, 60], [0, 70], [0, 70], [0, 70]].forEach(([woodLeft, coalMade], day) => {
            expect(days[day][0]).toBeCloseTo(woodLeft);
            expect(days[day][1]).toBeCloseTo(coalMade);
        });
        expect(made(kiln)).toBeCloseTo(0);
        expect(kiln.alerts).toHaveLength(1);
    });
});

describe('upgrades', () => {
    /** A toolmaker with 5 workers, and its state in a form that is easy to compare */
    function makeSmith() {
        const workshop = makeWorkshop({ buildings: [[Toolmaker, 5]], stock: PLENTY });
        const smith = workshop.buildings[0];
        smith.upgrades.forEach(upgrade => { upgrade.unlocked = true; });
        const state = () => ({
            makes: smith.outputResource.name,
            uses: inputsTaken(smith),
            supplied: workshop.storages.filter(s => s.supply.variable.currentValue > 0).map(s => s.resource.name),
            demanded: workshop.storages.filter(s => s.demand.variable.currentValue > 0).map(s => s.resource.name),
        });
        return { ...workshop, smith, state };
    }
    const STONE = { makes: 'stone tools', uses: { stone: 5, wood: 5 }, supplied: ['stone tools'], demanded: ['wood', 'stone'] };
    const IRON = { makes: 'iron tools', uses: { iron: 5, coal: 10, wood: 5 }, supplied: ['iron tools'], demanded: ['coal', 'wood', 'iron'] };
    const STEEL = { ...IRON, makes: 'steel tools', uses: { iron: 5, coal: 20, wood: 5 }, supplied: ['steel tools'] };

    test('swap the output and the inputs, and downgrading swaps them back', () => {
        const { smith, storages, state } = makeSmith();
        expect(state()).toEqual(STONE);
        smith.upgrade(storages);
        expect(state()).toEqual(IRON);
        smith.upgrade(storages);
        expect(state()).toEqual(STEEL);
        smith.downgrade(storages);
        expect(state()).toEqual(IRON);
        smith.downgrade(storages);
        expect(state()).toEqual(STONE);
    });

    test('the new output is limited by the new inputs, and no longer by the old ones', () => {
        const { smith, storages, storage } = makeSmith();
        smith.upgrade(storages);
        storage(stone).oneOffDemand(1e6, 'test');
        expect(made(smith)).toBeCloseTo(100);
        storage(coal).oneOffDemand(995, 'test');
        expect(made(smith)).toBeCloseTo(50);
        expect(smith.minPropDemandSatisfied.currentValue).toBeCloseTo(0.5);
        expectNoWaste([smith]);
    });

    test('the workers stay', () => {
        const { smith, storages } = makeSmith();
        smith.upgrade(storages);
        expect(smith.filledJobs.currentValue).toBe(5);
        smith.setNewFilledJobs(2);
        expect(made(smith)).toBeCloseTo(40);
        smith.setNewFilledJobs(0);
        expect(made(smith)).toBe(0);
    });

    test('housing: the old huts are gone and the new ones are there at once', () => {
        const { buildings: [huts], storages, expected } = makeWorkshop({ buildings: [[Housing, 0]], stock: PLENTY });
        huts.upgrade(storages, true);
        expect([expected(mudHuts), expected(woodenHuts)]).toEqual([0, 100]);
    });

    test('of a weapon maker change nothing for other buildings with the same inputs', () => {
        const { buildings: [kiln, weapons], storages } = makeWorkshop({ buildings: [[CharcoalKiln, 5], [WeaponMaker, 5]], stock: PLENTY });
        weapons.upgrade(storages, true);
        expect(made(kiln)).toBeCloseTo(15);
        expect(inputsTaken(kiln).wood).toBeCloseTo(4.5);
        expect(inputsTaken(weapons)).toEqual({ iron: 2.5, coal: 2.5 });
    });
});
