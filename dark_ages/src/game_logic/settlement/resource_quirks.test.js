/**
 * resource_quirks.test.js
 *
 * What the resource system does TODAY in odd or extreme cases, with exact numbers. These tests do not say
 * that it is right: if one breaks after a change, it tells you what the change did. Decide whether that was
 * wanted, then update or delete the test.
 *
 * Grouped by what we think of it:
 *   1. Bugs that banking every storage first should fix        (planned change "a")
 *   2. Bugs that one allocation pass per settlement should fix (planned change "b")
 *   3. Bugs that neither of them fixes
 *   4. Unclear: ask Vincent
 *   5. Probably intended
 * A bug has two tests: "today" (what happens) and knownBug (what should happen, see resourceTestHelpers.js).
 *
 * How the resource system SHOULD work is in resource.test.js, production.test.js and resource_flow.test.js.
 * The catalogue of these quirks is in knowledge.md.
 */

import {
    Bowyer, Brewery, CharcoalKiln, ConstructionSite, Farm, Housing, LumberjacksHut, Stonecutters, Storage, Tavern, Toolmaker, WeaponMaker,
} from './building';
import { Resources } from './resource';
import { SettlementComponent } from './settlement';
import { TradeAgreement } from '../diplomacy';
import {
    demandFrom, inputsTaken, knownBug, makeStorage, makeVillage, makeWorkshop, nextDay, readLedger, setUpEnvironment, setValue, supplyTo,
} from './resourceTestHelpers';

setUpEnvironment();

const {
    beer, coal, food, iron, ironSpears, ironTools, ironWeaponry, labourTime, mudHuts, steelTools, stone, stoneBricks, stoneTools, wood,
} = Resources;

const made = building => building.totalProduction.currentValue;
const satisfied = building => building.minPropDemandSatisfied.currentValue;
const takeAll = storage => storage.oneOffDemand(storage.amount.baseValue, 'test');

/** 40 people who do nothing, on day 2 (on day 1 happiness and health jump). Nobody comes, goes or dies. */
function makeQuietVillage({ stock, ...options } = {}) {
    const village = makeVillage({
        population: 40, sizes: { [Farm.name]: 12, [Housing.name]: 9, [Storage.name]: 2 }, workers: {}, freezePopulation: true, ...options,
    });
    nextDay(village);
    Object.entries(stock || {}).forEach(([key, amount]) => {
        const storage = village.storage(Resources[key]);
        takeAll(storage);
        storage.oneOffSupply(amount, 'test');
    });
    return village;
}

function expectNumbers(actual, expected) {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 4));
}

// ═══ 1. Bugs that banking every storage first should fix ══════════════════════

describe('1. fixed by banking every storage first', () => {
    // Why: at the tick each storage banks and shares out again before the next one banks, in the order of
    // `Resources`. Once the input is banked, the building has nothing left and its output drops, before it is banked.
    describe('the output of the day on which an input runs out is lost', () => {
        const brewLastFood = () => makeWorkshop({ buildings: [[Brewery, 3]], stock: { food: 1, beer: 10 } });

        test('today: 5 beer was shown, the food is gone, and there is no beer', () => {
            const { expected, stock, clock } = brewLastFood();
            expectNumbers([expected(food), expected(beer)], [0, 15]);
            clock.forceTick();
            expectNumbers([stock(food), stock(beer)], [0, 10]);
        });
        knownBug('the beer is there the next day', () => {
            const { stock, clock } = brewLastFood();
            clock.forceTick();
            expectNumbers([stock(food), stock(beer)], [0, 15]);
        });
    });

    describe('every building that makes something later in the list than its input loses it', () => {
        // Every building with an accumulating output, one day of its input, and whether it loses the output
        const CASES = [
            ['Charcoal kiln', CharcoalKiln, 0, { wood: 0.9 }, coal, 3, false], // Only coal comes before its input (wood)
            ['Brewery', Brewery, 0, { food: 0.8 }, beer, 4, true],
            ["Stonecutter's workshop", Stonecutters, 0, { stone: 2, wood: 2 }, stoneBricks, 1, true],
            ['Bowyer', Bowyer, 0, { wood: 0.2 }, Resources.bows, 1, true],
            ['Toolmaker', Toolmaker, 0, { stone: 1, wood: 1 }, stoneTools, 20, true],
            ['Blacksmith (Iron)', Toolmaker, 1, { iron: 1, coal: 2, wood: 1 }, ironTools, 20, true],
            ['Blacksmith (Steel)', Toolmaker, 2, { iron: 1, coal: 4, wood: 1 }, steelTools, 20, true],
            ['Stone weapon maker', WeaponMaker, 0, { stone: 0.2, wood: 0.15 }, Resources.stoneWeaponry, 1, true],
            ['Military blacksmith (Iron)', WeaponMaker, 1, { iron: 0.5, coal: 0.5 }, ironWeaponry, 1, true],
            ['Military blacksmith (Steel)', WeaponMaker, 2, { iron: 0.5, coal: 0.5 }, Resources.steelWeaponry, 1, true],
        ];
        const bankLastInputs = (BuildingClass, upgrades, inputs, output) => {
            const workshop = makeWorkshop({ buildings: [[BuildingClass, 1]] });
            for (let i = 0; i < upgrades; i++) workshop.buildings[0].upgrade(workshop.storages, true);
            Object.entries(inputs).forEach(([key, amount]) => workshop.storage(Resources[key]).oneOffSupply(amount, 'test'));
            const shown = workshop.expected(output);
            workshop.clock.forceTick();
            return { shown, banked: workshop.stock(output) };
        };

        test.each(CASES)('today: %s', (_, BuildingClass, upgrades, inputs, output, amount, isLost) => {
            const { shown, banked } = bankLastInputs(BuildingClass, upgrades, inputs, output);
            expectNumbers([shown, banked], [amount, isLost ? 0 : amount]);
        });
        CASES.filter(([, , , , , , isLost]) => isLost).forEach(([name, BuildingClass, upgrades, inputs, output, amount]) => {
            knownBug(`${name} keeps its output`, () => {
                expect(bankLastInputs(BuildingClass, upgrades, inputs, output).banked).toBeCloseTo(amount);
            });
        });
    });

    describe('if the first of two inputs runs out, it is used up but the second is not', () => {
        // Why: wood is banked before stone. By the time stone is banked, the workshop has stopped for lack of wood.
        const cutLastWood = () => makeWorkshop({ buildings: [[Stonecutters, 5]], stock: { wood: 4, stone: 100 } });

        test('today: the wood is gone, no stone was used, no bricks were made', () => {
            const { expected, stock, clock } = cutLastWood();
            expectNumbers([expected(wood), expected(stone), expected(stoneBricks)], [0, 96, 2]);
            clock.forceTick();
            expectNumbers([stock(wood), stock(stone), stock(stoneBricks)], [0, 100, 0]);
        });
        knownBug('both inputs are used for the bricks', () => {
            const { stock, clock } = cutLastWood();
            clock.forceTick();
            expectNumbers([stock(wood), stock(stone), stock(stoneBricks)], [0, 96, 2]);
        });
    });

    describe('the treasury gets the market income of the next day', () => {
        // Why: it banks after all storages have shared out the new stock. (a) only fixes this if the treasury
        // banks together with the storages, or at least before they share out again.
        function sellOut() {
            const village = makeQuietVillage({ stock: { iron: 10 } });
            supplyTo(village.storage(iron), 4);
            const market = village.marketFor(iron);
            setValue(market.desiredSellProp, 0.45); // 18 a day
            return { village, price: market.marketSellPrice.currentValue, sold: market.actualSellAmount.currentValue };
        }

        test('today: 14 iron leaves, but only tomorrow\'s 4 are paid for', () => {
            const { village, price, sold } = sellOut();
            expect(sold).toBeCloseTo(14);
            expect(village.game.treasury.currentValue).toBeCloseTo(1000 + 14 * price);
            nextDay(village);
            expect(village.storage(iron).amount.baseValue).toBeCloseTo(0);
            expect(village.game.treasury.baseValue).toBeCloseTo(1000 + 4 * price);
        });
        knownBug('all 14 are paid for', () => {
            const { village, price } = sellOut();
            nextDay(village);
            expect(village.game.treasury.baseValue).toBeCloseTo(1000 + 14 * price);
        });
    });

    describe('on day 1 a shortage already hurts the production of that same day', () => {
        // Why: on day 1 happiness and health jump to their target instead of trending. Food is banked first, people
        // are hungry, productivity drops, and then the other storages are banked.
        function runDayOne() {
            const village = makeVillage({
                population: 40, sizes: { [Farm.name]: 12, [Housing.name]: 9 }, stock: { food: 40, coal: 40 }, freezePopulation: true,
                workers: { [ConstructionSite.name]: 5 },
            });
            const { amount } = village.storage(labourTime);
            const before = amount.baseValue;
            const shown = amount.currentValue - before;
            nextDay(village);
            return { shown, banked: amount.baseValue - before };
        }

        test('today: less labour time than was shown', () => {
            const { shown, banked } = runDayOne();
            expectNumbers([shown, banked], [4.3, 1.135]);
        });
        knownBug('as much as was shown', () => {
            const { shown, banked } = runDayOne();
            expect(banked).toBeCloseTo(shown);
        });
    });
});

// ═══ 2. Bugs that one allocation pass per settlement should fix ═══════════════

describe('2. fixed by one allocation pass per settlement', () => {
    // Why: a tavern was added before the brewery, so it gets food first, but it also needs the brewery's beer. More
    // beer -> the tavern takes more food -> less beer -> ... Variable gives up after 10 rounds, at any point of the
    // circle, with different parts of the system believing different things.
    // 1 tavern worker wants 4 food and 4 beer. A brewer makes 4 beer from 0.8 food.
    const makeTavernFirst = (brewers, stock) => makeWorkshop({ buildings: [[Tavern, 1], [Brewery, brewers]], stock });

    describe('with little food, the tavern and the brewery are both short while food is left over', () => {
        // [brewers, food, how well the tavern and the brewery work, food left]
        test.each([
            [1, 3, 0, 0, 3],
            [1, 4.2, 0.25, 0.25, 3],
            [3, 4.2, 0.25, 1 / 12, 3],
        ])('today: %d brewers, %d food', (brewers, stock, tavernWorks, breweryWorks, foodLeft) => {
            const { buildings: [tavern, brewery], expected } = makeTavernFirst(brewers, { food: stock });
            expectNumbers([satisfied(tavern), satisfied(brewery), expected(food)], [tavernWorks, breweryWorks, foodLeft]);
        });
        // What (b) should give: the brewery is a producer for the tavern, so it goes first
        [[1, 3, 0.55, 1], [1, 4.2, 0.85, 1], [3, 4.2, 0.45, 1]].forEach(([brewers, stock, tavernWorks, breweryWorks]) => {
            knownBug(`${brewers} brewers, ${stock} food: the brewery gets what it needs, the tavern gets the rest`, () => {
                const { buildings: [tavern, brewery], expected } = makeTavernFirst(brewers, { food: stock });
                expectNumbers([satisfied(tavern), satisfied(brewery), expected(food)], [tavernWorks, breweryWorks, 0]);
            });
        });
    });

    describe('they can stay stuck', () => {
        const runDays = () => {
            const { buildings, stock, clock } = makeTavernFirst(3, { food: 4.2 });
            for (let day = 0; day < 5; day++) clock.forceTick();
            return [...buildings.map(made), stock(food)];
        };
        test('today: after a day neither makes anything, with 3 food in stock', () => {
            expectNumbers(runDays(), [0, 0, 3]);
        });
        knownBug('the food gets used', () => {
            expect(runDays()[2]).toBeCloseTo(0);
        });
    });

    describe('the last click decides, and beer can come from nothing', () => {
        const changeTavernWorkers = () => {
            const { buildings: [tavern, brewery] } = makeTavernFirst(3, { food: 5 });
            const before = made(brewery);
            tavern.setNewFilledJobs(2);
            tavern.setNewFilledJobs(1);
            return { before, after: made(brewery), foodTaken: inputsTaken(brewery).food };
        };
        test('today: adding and removing a tavern worker raises the beer from 5 to 12, with the same food', () => {
            const { before, after, foodTaken } = changeTavernWorkers();
            expectNumbers([before, after, foodTaken], [5, 12, 1]);
        });
        knownBug('a change that is undone leaves everything as it was', () => {
            const { before, after } = changeTavernWorkers();
            expect(after).toBeCloseTo(before);
        });
        knownBug('5 beer for every food', () => {
            const { after, foodTaken } = changeTavernWorkers();
            expect(after).toBeCloseTo(5 * foodTaken);
        });
    });

    describe('the same in a real settlement: the order of hiring matters', () => {
        function hire(...order) {
            const village = makeVillage({
                population: 90, freezePopulation: true, workers: {},
                sizes: { [Farm.name]: 12, [Housing.name]: 9, [Brewery.name]: 2, [Tavern.name]: 2, [Storage.name]: 3 },
            });
            [1, 2, 3].forEach(() => nextDay(village));
            takeAll(village.storage(food));
            takeAll(village.storage(beer));
            village.storage(food).oneOffSupply(2, 'test');
            const workers = { [Tavern.name]: 2, [Brewery.name]: 6 };
            order.forEach(BuildingClass => village.building(BuildingClass).setNewFilledJobs(workers[BuildingClass.name]));
            const brewery = village.building(Brewery);
            return { output: made(brewery), foodTaken: inputsTaken(brewery).food };
        }
        test('today: the brewery takes the same food, but makes 4.8 beer or 1.04', () => {
            const [tavernLast, breweryLast] = [hire(Brewery, Tavern), hire(Tavern, Brewery)];
            expectNumbers([tavernLast.output, tavernLast.foodTaken], [4.8, 0.96]);
            expectNumbers([breweryLast.output, breweryLast.foodTaken], [1.04, 0.96]);
        });
        knownBug('the same beer in either order', () => {
            expect(hire(Tavern, Brewery).output).toBeCloseTo(hire(Brewery, Tavern).output);
        });
    });

    describe('when using a resource lowers its own supply, what is used and what there is don\'t quite match', () => {
        // Why: the same limit of 10 rounds. The values get closer every round, but don't arrive. In a real village
        // this happens through tools -> productivity -> production, and is at most a few tenths of a percent.
        // (b) is only exact here if it repeats the pass, or uses the productivity of the day before.
        function makeFeedback() {
            const { storage } = makeStorage();
            const supply = supplyTo(storage, 6);
            const user = demandFrom(storage, 4);
            demandFrom(storage, 10, { priority: 2 }); // Uses what is left
            storage.demands[0].actualDesiredPropFulfilled.subscribe(() => setValue(supply, 6 - user.received / 2));
            setValue(user.total, 2);
            setValue(user.desiredProp, 0.5);
            setValue(user.desiredProp, 1);
            setValue(user.total, 8); // Supply is 6 minus half of what is used, so it should settle at 4
            return [user.received, storage.demand.variable.currentValue]; // Nothing is left for the second
        }
        test('today: they differ by 0.003', () => {
            expectNumbers(makeFeedback(), [4.00098, 3.99805]);
        });
        knownBug('both are the same', () => {
            const [received, used] = makeFeedback();
            expect(used).toBeCloseTo(received, 4);
        });
    });
});

// ═══ 3. Bugs that neither planned change fixes ════════════════════════════════

describe('3. other bugs', () => {
    describe('overflow is out of date once the storage is full', () => {
        // Why: expectedExcess is updated when `amount` changes its current value. A storage that fills up at the tick was
        // already shown as full, so nothing changes, and the last partial overflow stays.
        const fillUp = () => {
            const { storage, clock } = makeStorage({ storageMultiplier: 100 });
            storage.oneOffSupply(95, 'test');
            supplyTo(storage, 10);
            return [1, 2, 3].map(() => {
                const overflow = storage.expectedExcess.currentValue;
                clock.forceTick();
                return overflow;
            });
        };
        test('today: 5 of the 10 overflow on the first day, and on every day after it', () => {
            expectNumbers(fillUp(), [5, 5, 5]);
        });
        // Watch out: this hides that the treasury banks the overflow of the next day. Fixing only one of them
        // makes the first day wrong.
        knownBug('5 on the first day, then all 10', () => {
            expectNumbers(fillUp(), [5, 10, 10]);
        });
    });

    describe('demolishing a full storage building earns gold every day, forever', () => {
        // Why: the same as above. The goods that no longer fit are gone after a day, but are sold again every day.
        function demolishStorage() {
            const village = makeQuietVillage({ stock: { iron: 300 } });
            village.building(Storage).demolish();
            const price = village.marketFor(iron).marketSellPrice.currentValue;
            const goods = [1, 2, 3].map(() => {
                nextDay(village);
                return (village.game.treasury.baseValue - 1000) / price;
            });
            return { goods, stock: village.storage(iron).amount.baseValue };
        }
        test('today: 100 iron too many is sold 3 times in 3 days', () => {
            const { goods, stock } = demolishStorage();
            expect(stock).toBe(200);
            expectNumbers(goods, [100, 200, 300]);
        });
        knownBug('it is sold once', () => {
            expectNumbers(demolishStorage().goods, [100, 100, 100]);
        });
    });

    describe('goods that are put in a storage directly are not shared out until something else happens', () => {
        // Why: nothing listens to the stock. oneOffDemand() and oneOffSupply() call updateDemands() themselves, but
        // Settlement.disarmSoldiers() and the starting resources of a scenario set the stock directly.
        function disarm() {
            const village = makeQuietVillage({ stock: { ironWeaponry: 5 } });
            const market = village.marketFor(ironWeaponry);
            village.settlement.armSoldiers(ironSpears, 5);
            setValue(market.desiredSellProp, 0.1);
            village.settlement.disarmSoldiers(ironSpears, 5);
            const stock = village.storage(ironWeaponry).amount.baseValue;
            const now = market.actualSellAmount.currentValue;
            nextDay(village);
            return [stock, now, market.actualSellAmount.currentValue];
        }
        test('today: weapons that come back are only for sale the next day', () => {
            expectNumbers(disarm(), [5, 0, 4]);
        });
        knownBug('they are for sale at once', () => {
            expect(disarm()[1]).toBeCloseTo(4);
        });
    });

    describe('after an upgrade the "insufficient input" alert no longer follows the inputs', () => {
        // Why: the constructor of ResourceBuilding subscribes to minPropDemandSatisfied, but changeInputResources() replaces it
        function runOutAfterUpgrade() {
            const { buildings: [smith], storages, storage } = makeWorkshop({
                buildings: [[Toolmaker, 4]], stock: { stone: 100, wood: 100, iron: 100, coal: 100 },
            });
            smith.upgrade(storages, true);
            takeAll(storage(iron));
            return smith;
        }
        test('today: no alert when the iron runs out, until the number of workers changes', () => {
            const smith = runOutAfterUpgrade();
            expect(made(smith)).toBe(0);
            expect(smith.alerts).toHaveLength(0);
            smith.setNewFilledJobs(3);
            expect(smith.alerts).toHaveLength(1);
        });
        knownBug('an alert as soon as the iron runs out', () => {
            expect(runOutAfterUpgrade().alerts).toHaveLength(1);
        });
    });

    describe('the order of upgrading decides who gets a scarce input', () => {
        // Why: new inputs mean a new demand, which goes to the end of the queue. (b) only fixes this if it goes through
        // the buildings in a fixed order.
        function upgradeBoth(...order) {
            const { buildings, storages, storage } = makeWorkshop({
                buildings: [[WeaponMaker, 4], [Toolmaker, 4]], stock: { coal: 100, wood: 100 },
            });
            order.forEach(i => buildings[i].upgrade(storages, true));
            storage(iron).oneOffSupply(2, 'test'); // The weapon maker wants 2, the toolmaker wants 4
            return buildings.map(satisfied);
        }
        test('today: the one that was upgraded first gets the iron', () => {
            expectNumbers(upgradeBoth(0, 1), [1, 0]);
            expectNumbers(upgradeBoth(1, 0), [0, 0.5]);
        });
        knownBug('the same result in either order', () => {
            expectNumbers(upgradeBoth(1, 0), upgradeBoth(0, 1));
        });

        function upgradeAndDowngrade() {
            const { buildings, storages } = makeWorkshop({ buildings: [[WeaponMaker, 4], [Toolmaker, 4]], stock: { stone: 100, wood: 2 } });
            const before = buildings.map(satisfied);
            buildings[0].upgrade(storages, true);
            buildings[0].downgrade(storages);
            return { before, after: buildings.map(satisfied) };
        }
        test('today: downgrading again doesn\'t give the place in the queue back', () => {
            const { before, after } = upgradeAndDowngrade();
            expectNumbers(before, [1, 0.35]);
            expectNumbers(after, [0, 0.5]);
        });
        knownBug('an upgrade that is undone leaves everything as it was', () => {
            const { before, after } = upgradeAndDowngrade();
            expectNumbers(after, before);
        });
    });

    describe('changes of less than 0.002% of a large stock are lost', () => {
        // Why: Variable ignores changes that small, and the tick then banks the old value. Only matters for resources
        // without a limit (labour time, research), from about 50000 times the daily change.
        const trickle = () => {
            const { storage, clock } = makeStorage({ storageMultiplier: null });
            storage.oneOffSupply(100000, 'test');
            storage.oneOffDemand(1, 'test');
            const paid = storage.amount.baseValue;
            clock.forceTick();
            const refunded = storage.amount.baseValue;
            supplyTo(storage, 1.9);
            [1, 2, 3].forEach(() => clock.forceTick());
            return [paid, refunded, storage.amount.baseValue];
        };
        test('today: a cost of 1 is refunded by the tick, and a supply of 1.9 a day never arrives', () => {
            expectNumbers(trickle(), [99999, 100000, 100000]);
        });
        knownBug('it adds up', () => {
            expectNumbers(trickle(), [99999, 99999, 100004.7]);
        });
    });

    describe('the stock has a tooltip that says "undefined"', () => {
        // Why: Building.build() and activateResearch() don't give oneOffDemand() an explanation
        const explainBuild = () => {
            const { buildings: [farm], storages, storage } = makeWorkshop({ buildings: [[Farm, 0]], stock: { wood: 5, labourTime: 5 } });
            farm.build(storages);
            return storage(wood).amount.baseValueExplanations;
        };
        test('today: after building something', () => {
            expect(explainBuild()).toEqual(['Turn start + undefined']);
        });
        knownBug('it says what was built', () => {
            expect(explainBuild().join()).not.toContain('undefined');
        });
    });
});

// ═══ 4. Unclear: ask Vincent ══════════════════════════════════════════════════

describe('4. unclear', () => {
    test('someone who arrives overnight already ate the day before', () => {
        // Why: the population is banked first, before the food. (a) may or may not change this.
        const village = makeVillage({ population: 40, sizes: { [Farm.name]: 12, [Housing.name]: 9 }, stock: { food: 450, coal: 200 }, workers: {} });
        const { settlement, storage } = village;
        [1, 2].forEach(() => nextDay(village));
        setValue(settlement.populationSizeInternal, 40.94); // 40.97 today, 41.00 tomorrow
        const { amount } = storage(food);
        const readDay = () => [settlement.populationSizeExternal.currentValue, amount.baseValue - amount.currentValue];
        expectNumbers(readDay(), [40, 40]);
        const before = amount.baseValue;
        nextDay(village);
        expectNumbers([readDay()[0], before - amount.baseValue], [41, 41]);
    });

    test('production that does not fit is sold, but a delivery that does not fit is lost', () => {
        // Why: oneOffSupply() (trade agreements) clamps the stock straight away, so nothing sees the overflow
        const { storage, game, marketFor } = makeQuietVillage({ stock: { iron: 395 } });
        storage(iron).oneOffSupply(50, 'test');
        expect(storage(iron).amount.baseValue).toBe(400);
        expect(game.treasury.currentValue).toBe(1000);
        supplyTo(storage(iron), 50);
        expect(game.treasury.currentValue).toBeCloseTo(1000 + 50 * marketFor(iron).marketSellPrice.currentValue);
    });

    test('overflow is sold without a limit, also when bankrupt', () => {
        // Why: it doesn't go through desiredSellProp, which is limited by the trade factor
        const { storage, settlement, marketFor, game } = makeQuietVillage({ stock: { iron: 400 } });
        setValue(game.treasury, -10);
        supplyTo(storage(iron), 100);
        const mostYouCanSell = settlement.market.marketAmountFactor.currentValue * 40;
        expect(mostYouCanSell).toBeLessThan(20);
        expect(marketFor(iron).autoSellIncome.currentValue).toBeCloseTo(100 * marketFor(iron).marketSellPrice.currentValue);
    });

    test('buying into a full storage buys high and sells low', () => {
        const { marketFor, storage, game } = makeQuietVillage({ stock: { iron: 400 } });
        const market = marketFor(iron);
        setValue(market.buyProp, 0.2);
        expect(storage(iron).amount.currentValue).toBe(400);
        expect(game.treasury.currentValue).toBeCloseTo(
            1000 - 8 * (market.marketBuyPrice.currentValue - market.marketSellPrice.currentValue)
        );
    });

    test('you can buy more than you can pay for, once', () => {
        // Why: buying isn't limited by the treasury. Being in debt stops it, from the next day
        const village = makeQuietVillage({ stock: { iron: 100 } });
        const { marketFor, storage, game } = village;
        setValue(marketFor(iron).buyProp, 0.2);
        const price = marketFor(iron).marketBuyPrice.currentValue;
        setValue(game.treasury, 5);
        nextDay(village);
        expect(storage(iron).amount.baseValue).toBeCloseTo(108);
        expect(game.treasury.baseValue).toBeCloseTo(5 - 8 * price);
        expect([game.bankrupt.currentValue, marketFor(iron).buyAmount.currentValue]).toEqual([1, 0]);
        nextDay(village);
        expect(storage(iron).amount.baseValue).toBeCloseTo(108);
        expect(game.treasury.baseValue).toBeCloseTo(5 - 8 * price);
    });

    test('with exactly 0 gold you stay what you were, bankrupt or not', () => {
        const { game } = makeQuietVillage();
        const states = [10, 0, -1, 0, 1].map(gold => {
            setValue(game.treasury, gold);
            return game.bankrupt.currentValue;
        });
        expect(states).toEqual([0, 0, 1, 1, 0]);
    });

    test('pressing "Sell" while bankrupt can leave you buying and selling the same thing', () => {
        // Why: the button looks at the current buyProp, which is 0 when bankrupt, and not at the one that returns later
        const { marketFor, storage, game } = makeQuietVillage({ stock: { iron: 100 } });
        const market = marketFor(iron);
        const press = direction => SettlementComponent.prototype.buyFromMarket.call(
            { getAmount: SettlementComponent.prototype.getAmount }, { shiftKey: true, stopPropagation: () => {} }, market, direction
        );
        press(1);
        setValue(game.treasury, -1);
        press(-1);
        expectNumbers([market.buyAmount.currentValue, market.actualSellAmount.currentValue], [0, 4]);
        setValue(game.treasury, 10);
        expectNumbers([market.buyAmount.currentValue, market.actualSellAmount.currentValue], [4, 4]);
        expect(storage(iron).amount.currentValue).toBeCloseTo(100);
        expect(market.netIncome.currentValue).toBeCloseTo(4 * (market.marketSellPrice.currentValue - market.marketBuyPrice.currentValue));
    });

    test('an upgrade destroys the old goods, except what is used that day', () => {
        // Why: changeOutputResource() destroys the current value, which is the stock after today's use
        const { buildings: [smith], storages, storage, stock, clock } = makeWorkshop({
            buildings: [[Toolmaker, 4]], stock: { stone: 100, wood: 100, stoneTools: 100 },
        });
        demandFrom(storage(stoneTools), 30, { priority: 2 });
        smith.upgrade(storages, true);
        expect(stock(stoneTools)).toBeCloseTo(30);
        clock.forceTick();
        expect(stock(stoneTools)).toBeCloseTo(0);
    });

    test('a downgrade is free, gives nothing back, and destroys the goods as well', () => {
        const { buildings: [smith], storages, stock, clock } = makeWorkshop({
            buildings: [[Toolmaker, 5]], stock: { stone: 100, wood: 100, iron: 1000, coal: 100, stoneBricks: 1000, labourTime: 1000 },
        });
        smith.upgrade(storages, true);
        expect([stock(iron), stock(stoneBricks), stock(labourTime)]).toEqual([750, 750, 500]);
        clock.forceTick();
        expect(stock(ironTools)).toBe(100);
        smith.downgrade(storages);
        expect([stock(iron), stock(stoneBricks), stock(labourTime), stock(ironTools)]).toEqual([745, 750, 500, 0]);
    });

    test('among equals the first one takes everything, instead of sharing', () => {
        const { storage } = makeStorage();
        storage.oneOffSupply(10, 'test');
        const [first, second] = [demandFrom(storage, 10), demandFrom(storage, 10)];
        expect([first.received, second.received]).toEqual([10, 0]);
        first.remove();
        const firstAgain = demandFrom(storage, 10);
        expect([second.received, firstAgain.received]).toEqual([10, 0]);
    });

    test('automatic job assignment prefers a building without input over the same one with input', () => {
        // Why: calculateBuildingJobPriority() multiplies by 0.1 when the inputs are there, instead of when they are not.
        // A building without workers also counts as without input, see group 5.
        const { settlement, building, storage } = makeQuietVillage({ stock: { wood: 100, coal: 0 } });
        const kiln = building(CharcoalKiln);
        const getPriority = () => settlement.calculateBuildingJobPriority(kiln, settlement.resourceBuildings.indexOf(kiln)).priority;
        kiln.setNewFilledJobs(6);
        const withWood = getPriority();
        takeAll(storage(wood));
        const withoutWood = getPriority();
        kiln.setNewFilledJobs(0);
        expectNumbers([withWood, withoutWood, getPriority()], [0.1725, 1.725, 0.225]);
    });

    test('goods that can not be stored can be offered in a trade agreement, which then always fails', () => {
        const { settlement, game, storage } = makeQuietVillage();
        const reasons = [];
        const agreement = new TradeAgreement({
            fromSettlement: settlement, fromResource: mudHuts, fromAmount: 5, toSettlement: game.settlements[1], toResource: food, toAmount: 0,
            gameClock: game.gameClock, onCancel: (_, reason) => reasons.push(reason),
        });
        expect(storage(mudHuts).amount.currentValue).toBe(50); // 50 spare huts, but the stock is 0
        agreement.exchange();
        expect(reasons).toEqual(['Village 1 could not deliver 5 mud huts']);
    });

    test('a delivery of something that can not be stored is shown as spare forever, but nobody can use it', () => {
        // Why: the stock counts for `amount`, but not for updateDemands(). Nothing in the game does this at the moment
        const { storage, clock } = makeStorage({ cumulates: false, storageMultiplier: null });
        const demand = demandFrom(storage, 4);
        storage.oneOffSupply(5, 'test');
        clock.forceTick();
        clock.forceTick();
        expect([demand.received, storage.amount.currentValue]).toEqual([0, 5]);
    });

    test('hiring directly can give more jobs than there are people', () => {
        // Why: only addWorkersToBuilding() looks at the unemployed. adjustJobs() repairs it when the population or the
        // number of jobs changes
        const { settlement, building } = makeQuietVillage();
        building(Farm).setNewFilledJobs(38);
        settlement.addWorkersToBuilding(building(LumberjacksHut), 5);
        expect(building(LumberjacksHut).filledJobs.currentValue).toBe(2);
        building(CharcoalKiln).setNewFilledJobs(3);
        expect(settlement.unemployed.currentValue).toBe(-3);
    });

    test('part of a worker can work', () => {
        const { buildings: [farm] } = makeWorkshop({ buildings: [[Farm, 1.5]] });
        expect(made(farm)).toBeCloseTo(1.5);
    });
});

// ═══ 5. Probably intended ═════════════════════════════════════════════════════

describe('5. probably intended', () => {
    test('someone who wants nothing is 0% satisfied, so a building without workers counts as without input', () => {
        // Why: updateDemands() sets 0 for a demand of 0. min(1, remaining / needed) must keep this, or jobs, alerts and
        // market sales change
        const { buildings: [kiln, farm] } = makeWorkshop({ buildings: [[CharcoalKiln, 0], [Farm, 0]], stock: { wood: 100 } });
        expect([satisfied(kiln), kiln.alerts]).toEqual([0, []]);
        expect(satisfied(farm)).toBe(1); // Needs no input at all
        kiln.setNewFilledJobs(1);
        expect(satisfied(kiln)).toBe(1);
    });

    test('a change just before the tick counts for the whole day', () => {
        const { buildings: [farm], stock, clock } = makeWorkshop({ buildings: [[Farm, 0]] });
        farm.setNewFilledJobs(10);
        clock.forceTick();
        expect(stock(food)).toBe(10);
        farm.setNewFilledJobs(0);
        clock.forceTick();
        expect(stock(food)).toBe(10);
    });

    test('building can only be paid from the stock, not from what is made today', () => {
        const { buildings: [farm, site, hut], storages, clock, stock } = makeWorkshop({
            buildings: [[Farm, 0], [ConstructionSite, 5], [LumberjacksHut, 5]],
        });
        expect(farm.canBuild(storages)).toBe(false);
        clock.forceTick();
        expect([stock(labourTime), stock(wood)]).toEqual([5, 5]);
        expect(farm.canBuild(storages)).toBe(true); // Costs exactly 5 of both
        farm.build(storages);
        expect([stock(labourTime), stock(wood), farm.size.currentValue]).toEqual([0, 0, 11]);
        expect([made(site), made(hut)]).toEqual([5, 5]);
    });

    test('a purchase goes before all work of that day', () => {
        const { buildings: [kiln, farm], storages } = makeWorkshop({ buildings: [[CharcoalKiln, 5], [Farm, 0]], stock: { wood: 6, labourTime: 5 } });
        expect(made(kiln)).toBeCloseTo(15);
        farm.build(storages);
        expect(made(kiln)).toBeCloseTo(10 / 3); // From the last 1 wood
    });

    describe('a storage that shrinks below its contents', () => {
        const shrink = () => {
            const all = makeStorage({ storageMultiplier: 100, size: 2 });
            all.storage.oneOffSupply(180, 'test');
            setValue(all.size, 1);
            return all;
        };
        test('shows only what fits, but everything can still be used until the tick', () => {
            const { storage, clock } = shrink();
            expectNumbers([storage.amount.baseValue, storage.amount.currentValue, storage.expectedExcess.currentValue], [180, 100, 80]);
            const demand = demandFrom(storage, 150);
            expectNumbers([demand.received, storage.amount.currentValue, storage.expectedExcess.currentValue], [150, 30, 0]);
            clock.forceTick();
            expect(storage.amount.baseValue).toBeCloseTo(30);
        });
        test('loses nothing if it grows back before the tick', () => {
            const { storage, size, clock } = shrink();
            setValue(size, 2);
            clock.forceTick();
            expect(storage.amount.baseValue).toBe(180);
        });
        test('keeps what fits at the tick', () => {
            const { storage, size, clock } = shrink();
            clock.forceTick();
            setValue(size, 2);
            expect(storage.amount.baseValue).toBe(100);
        });
        test('of size 0 stores nothing, but passes on what is made', () => {
            const { storage, clock } = makeStorage({ storageMultiplier: 100, size: 0, startingAmount: 50 });
            supplyTo(storage, 10);
            const demand = demandFrom(storage, 4);
            clock.forceTick();
            expectNumbers([storage.amount.baseValue, demand.received, storage.expectedExcess.currentValue], [0, 4, 6]);
        });
    });

    test('a storage multiplier of 0 means no limit, just like null', () => {
        // Labour time has 0. Its total storage is 0, but it does accumulate
        const { storage, clock } = makeStorage({ storageMultiplier: 0 });
        supplyTo(storage, 1000);
        clock.forceTick();
        clock.forceTick();
        expect([storage.amount.baseValue, storage.totalStorage.currentValue, storage.expectedExcess.currentValue]).toEqual([2000, 0, 0]);
    });

    test('a building keeps using its inputs when there is no room for the output', () => {
        const { buildings: [kiln], storage, expected } = makeWorkshop({ buildings: [[CharcoalKiln, 10]], stock: { wood: 100, coal: 2000 } });
        expect(expected(coal)).toBe(2000);
        expect(expected(wood)).toBeCloseTo(91);
        expect(storage(coal).expectedExcess.currentValue).toBeCloseTo(30);
        expect(kiln.alerts).toEqual([]);
    });

    test('brewers get their food before anyone eats', () => {
        const { building, settlement, storage } = makeQuietVillage({
            stock: { food: 1 }, sizes: { [Farm.name]: 12, [Housing.name]: 9, [Brewery.name]: 8, [Storage.name]: 2 },
        });
        const eaten = () => readLedger(settlement, storage(food)).eaten;
        expect(eaten()).toBeCloseTo(1);
        building(Brewery).setNewFilledJobs(24);
        expect(inputsTaken(building(Brewery)).food).toBeCloseTo(1);
        expect(eaten()).toBeCloseTo(0);
    });

    test('a shortage of food is spread equally, and a low ration only helps if it is below that', () => {
        const { settlement } = makeQuietVillage({ stock: { food: 10 } });
        const i = settlement.rationResources.indexOf(food);
        const achieved = [1, 0.5, 0.2].map(ration => {
            setValue(settlement.rationsDemanded[i], ration);
            return settlement.rationsAchieved[i].currentValue;
        });
        expectNumbers(achieved, [0.25, 0.25, 0.2]);
    });

    test('a ration is limited to between nothing and everything', () => {
        const { settlement, storage } = makeQuietVillage({ stock: { food: 100 } });
        const ration = settlement.rationsDemanded[settlement.rationResources.indexOf(food)];
        [[-5, 0, 0], [0.3, 0.3, 12], [5, 1, 40]].forEach(([change, result, eaten]) => {
            settlement.addToDesiredRation(ration, change);
            expectNumbers([ration.currentValue, readLedger(settlement, storage(food)).eaten], [result, eaten]);
        });
    });

    test('the market sells everything that is left today, without saving food for tomorrow', () => {
        const village = makeQuietVillage({ stock: { food: 50 } });
        const { settlement, storage, marketFor } = village;
        setValue(marketFor(food).desiredSellProp, 0.4); // 16, if there were enough
        const today = readLedger(settlement, storage(food));
        expectNumbers([today.eaten, today.sold], [40, 10]);
        nextDay(village);
        const tomorrow = readLedger(settlement, storage(food));
        expectNumbers([tomorrow.eaten, tomorrow.sold], [0, 0]);
    });

    test('trade is per inhabitant, and limited by the trade factor', () => {
        const { settlement, marketFor, storage } = makeQuietVillage({ stock: { iron: 200 } });
        const limit = settlement.market.marketAmountFactor.currentValue;
        const market = marketFor(iron);
        setValue(market.desiredSellProp, 0.25);
        expect(market.actualSellAmount.currentValue).toBeCloseTo(10);
        setValue(market.desiredSellProp, 5);
        expect(market.actualSellAmount.currentValue).toBeCloseTo(40 * limit);
        setValue(market.desiredSellProp, 0);
        setValue(market.buyProp, 5);
        expect(market.buyAmount.currentValue).toBeCloseTo(40 * limit);
        expect(storage(iron).amount.currentValue).toBeCloseTo(200 + 40 * limit);
    });

    test('what is bought today can be used today', () => {
        const { marketFor, building } = makeQuietVillage({ stock: { wood: 0 } });
        building(CharcoalKiln).setNewFilledJobs(6);
        expect(made(building(CharcoalKiln))).toBe(0);
        setValue(marketFor(wood).buyProp, 0.25);
        expect(satisfied(building(CharcoalKiln))).toBe(1);
    });

    test('everyone uses up one tool of every kind per day', () => {
        const { storage } = makeQuietVillage({ stock: { stoneTools: 100, ironTools: 50, steelTools: 10 } });
        expectNumbers([stoneTools, ironTools, steelTools].map(tool => storage(tool).amount.currentValue), [60, 10, 0]);
    });

    test('the coal of a season is used from its first until its last day', () => {
        const village = makeVillage({ population: 40, workers: {}, freezePopulation: true });
        const used = { spring: [], summer: [], autumn: [], winter: [] };
        for (let day = 0; day < 12; day++) {
            const { amount } = village.storage(coal);
            village.storage(coal).oneOffSupply(100 - amount.baseValue, 'test');
            const { season } = village.game.gameClock.translatedTime;
            nextDay(village);
            used[season].push(100 - amount.baseValue);
        }
        expect(used).toEqual({ spring: [40, 40, 40], summer: [20, 20, 20], autumn: [40, 40, 40], winter: [60, 60, 60] });
    });

    test('demolishing sends workers away, and rebuilding doesn\'t bring them back', () => {
        const { buildings: [kiln] } = makeWorkshop({ buildings: [[CharcoalKiln, 30]], stock: { wood: 100 } });
        kiln.demolish();
        expect(kiln.filledJobs.currentValue).toBe(27);
        kiln.forceNewSize(10);
        expect(kiln.filledJobs.currentValue).toBe(27);
    });

    test('housing does not depend on productivity', () => {
        const { buildings: [huts], expected } = makeWorkshop({ buildings: [[Housing, 0]] });
        setValue(huts.productivity, 0.5);
        expect(expected(mudHuts)).toBe(100);
    });
});
