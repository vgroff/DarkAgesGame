/**
 * resource_quirks.test.js
 *
 * What the resource system does TODAY in odd or extreme cases, with exact numbers. These tests do not say
 * that it is right: if one breaks after a change, it tells you what the change did. Decide whether that was
 * wanted, then update or delete the test.
 *
 * Grouped by what we think of it:
 *   1. Bugs that banking every storage first has fixed (these now test how it should work)
 *   2. Bugs that one allocation pass per settlement has fixed (these now test how it should work)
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

// ═══ 1. Fixed by banking every storage first (see ResourceAllocator) ══════════

describe('1. fixed by banking every storage first', () => {
    // Before, each storage banked and shared out again before the next one banked. Once the input was banked, the
    // building had nothing left, and its output dropped before that was banked.
    describe('the output of the day on which an input runs out is kept', () => {
        const brewLastFood = () => makeWorkshop({ buildings: [[Brewery, 3]], stock: { food: 1, beer: 10 } });

        test('the beer is there the next day', () => {
            const { stock, clock } = brewLastFood();
            clock.forceTick();
            expectNumbers([stock(food), stock(beer)], [0, 15]);
        });
    });

    describe('also for every other building, whatever the order of the resources', () => {
        // Every building with an accumulating output, one day of its input, and what it makes
        const CASES = [
            ['Charcoal kiln', CharcoalKiln, 0, { wood: 0.9 }, coal, 3],
            ['Brewery', Brewery, 0, { food: 0.8 }, beer, 4],
            ["Stonecutter's workshop", Stonecutters, 0, { stone: 2, wood: 2 }, stoneBricks, 1],
            ['Bowyer', Bowyer, 0, { wood: 0.2 }, Resources.bows, 1],
            ['Toolmaker', Toolmaker, 0, { stone: 1, wood: 1 }, stoneTools, 20],
            ['Blacksmith (Iron)', Toolmaker, 1, { iron: 1, coal: 2, wood: 1 }, ironTools, 20],
            ['Blacksmith (Steel)', Toolmaker, 2, { iron: 1, coal: 4, wood: 1 }, steelTools, 20],
            ['Stone weapon maker', WeaponMaker, 0, { stone: 0.2, wood: 0.15 }, Resources.stoneWeaponry, 1],
            ['Military blacksmith (Iron)', WeaponMaker, 1, { iron: 0.5, coal: 0.5 }, ironWeaponry, 1],
            ['Military blacksmith (Steel)', WeaponMaker, 2, { iron: 0.5, coal: 0.5 }, Resources.steelWeaponry, 1],
        ];
        const bankLastInputs = (BuildingClass, upgrades, inputs, output) => {
            const workshop = makeWorkshop({ buildings: [[BuildingClass, 1]] });
            for (let i = 0; i < upgrades; i++) workshop.buildings[0].upgrade(workshop.storages, true);
            Object.entries(inputs).forEach(([key, amount]) => workshop.storage(Resources[key]).oneOffSupply(amount, 'test'));
            const shown = workshop.expected(output);
            workshop.clock.forceTick();
            return { shown, banked: workshop.stock(output) };
        };

        test.each(CASES)('%s', (_, BuildingClass, upgrades, inputs, output, amount) => {
            const { shown, banked } = bankLastInputs(BuildingClass, upgrades, inputs, output);
            expectNumbers([shown, banked], [amount, amount]);
        });
    });

    describe('if one of two inputs runs out, both are used that day', () => {
        const cutLastWood = () => makeWorkshop({ buildings: [[Stonecutters, 5]], stock: { wood: 4, stone: 100 } });

        test('both inputs are used for the bricks', () => {
            const { stock, clock } = cutLastWood();
            clock.forceTick();
            expectNumbers([stock(wood), stock(stone), stock(stoneBricks)], [0, 96, 2]);
        });
    });

    describe('the treasury gets the market income of the day itself', () => {
        function sellOut() {
            const village = makeQuietVillage({ stock: { iron: 10 } });
            supplyTo(village.storage(iron), 4);
            const market = village.marketFor(iron);
            setValue(market.desiredSellProp, 0.45); // 18 a day
            return { village, price: market.marketSellPrice.currentValue, sold: market.actualSellAmount.currentValue };
        }

        test('all 14 are paid for', () => {
            const { village, price } = sellOut();
            nextDay(village);
            expect(village.game.treasury.baseValue).toBeCloseTo(1000 + 14 * price);
        });
    });

    describe('on day 1, when happiness and health jump, a shortage only hurts the production of the next day', () => {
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

        test('as much as was shown', () => {
            const { shown, banked } = runDayOne();
            expect(banked).toBeCloseTo(shown);
        });
    });
});

// ═══ 2. Fixed by one allocation pass per settlement (see allocation.js) ═══════

describe('2. fixed by one allocation pass per settlement', () => {
    // Before, a tavern that was added before the brewery got food first, but it also needs the brewery's beer. More
    // beer -> the tavern takes more food -> less beer -> ... and that went round in circles until Variable gave up.
    // 1 tavern worker wants 4 food and 4 beer. A brewer makes 4 beer from 0.8 food.
    const makeTavernFirst = (brewers, stock) => makeWorkshop({ buildings: [[Tavern, 1], [Brewery, brewers]], stock });

    describe('with little food, a tavern that was added before the brewery', () => {
        // The brewery is a producer for the tavern, so it goes first
        [[1, 3, 0.55, 1], [1, 4.2, 0.85, 1], [3, 4.2, 0.45, 1]].forEach(([brewers, stock, tavernWorks, breweryWorks]) => {
            test(`${brewers} brewers, ${stock} food: the brewery gets what it needs, the tavern gets the rest`, () => {
                const { buildings: [tavern, brewery], expected } = makeTavernFirst(brewers, { food: stock });
                expectNumbers([satisfied(tavern), satisfied(brewery), expected(food)], [tavernWorks, breweryWorks, 0]);
            });
        });
    });

    describe('no food stays behind while both are short of it', () => {
        const runDays = () => {
            const { buildings, stock, clock } = makeTavernFirst(3, { food: 4.2 });
            for (let day = 0; day < 5; day++) clock.forceTick();
            return [...buildings.map(made), stock(food)];
        };
        test('the food gets used', () => {
            expect(runDays()[2]).toBeCloseTo(0);
        });
    });

    describe('the last click doesn\'t decide, and beer can\'t come from nothing', () => {
        const changeTavernWorkers = () => {
            const { buildings: [tavern, brewery] } = makeTavernFirst(3, { food: 5 });
            const before = made(brewery);
            tavern.setNewFilledJobs(2);
            tavern.setNewFilledJobs(1);
            return { before, after: made(brewery), foodTaken: inputsTaken(brewery).food };
        };
        test('a change that is undone leaves everything as it was', () => {
            const { before, after } = changeTavernWorkers();
            expect(after).toBeCloseTo(before);
        });
        test('5 beer for every food', () => {
            const { after, foodTaken } = changeTavernWorkers();
            expect(after).toBeCloseTo(5 * foodTaken);
        });
    });

    describe('the same in a real settlement: the order of hiring doesn\'t matter', () => {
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
        test('the same beer in either order', () => {
            expect(hire(Tavern, Brewery).output).toBeCloseTo(hire(Brewery, Tavern).output);
        });
    });

    describe('when using a resource lowers its own supply, what is used and what there is still match', () => {
        // In a real village this happens through tools -> productivity -> production. The allocator repeats its pass
        function makeFeedback() {
            const { storage } = makeStorage();
            const supply = supplyTo(storage, 6);
            const user = demandFrom(storage, 4);
            demandFrom(storage, 10, { priority: 2 }); // Uses what is left
            storage.demands[0].proportion.subscribe(() => setValue(supply, 6 - user.received / 2));
            setValue(user.total, 2);
            setValue(user.desiredProp, 0.5);
            setValue(user.desiredProp, 1);
            setValue(user.total, 8); // Supply is 6 minus half of what is used, so it should settle at 4
            return [user.received, storage.demand.variable.currentValue]; // Nothing is left for the second
        }
        test('both are the same', () => {
            const [received, used] = makeFeedback();
            expect(used).toBeCloseTo(received, 4);
        });
    });
});

// ═══ 3. Bugs that neither planned change fixes ════════════════════════════════

describe('3. other bugs', () => {
    describe('(fixed) overflow on the day on which the storage fills up, and after it', () => {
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
        test('5 on the first day, then all 10', () => {
            expectNumbers(fillUp(), [5, 10, 10]);
        });
    });

    describe('(fixed) demolishing a full storage building sells what no longer fits', () => {
        function demolishStorage() {
            const village = makeQuietVillage({ stock: { iron: 300 } });
            village.building(Storage).demolish();
            const price = village.marketFor(iron).marketSellPrice.currentValue;
            const goods = [1, 2, 3].map(() => {
                nextDay(village);
                return (village.game.treasury.baseValue - 1000) / price;
            });
            return { goods, limit: village.settlement.market.tradeLimit.currentValue, stock: village.storage(iron).amount.baseValue };
        }
        test('it is sold once, up to the trade limit', () => {
            const { goods, limit } = demolishStorage();
            expect(limit).toBeLessThan(100); // That is how much doesn't fit
            expectNumbers(goods, [limit, limit, limit]);
        });
    });

    test('weapons that come back from disarmed soldiers are for sale at once', () => {
        const village = makeQuietVillage({ stock: { ironWeaponry: 5 } });
        const market = village.marketFor(ironWeaponry);
        village.settlement.armSoldiers(ironSpears, 5);
        setValue(market.desiredSellProp, 0.1);
        village.settlement.disarmSoldiers(ironSpears, 5);
        expectNumbers([village.storage(ironWeaponry).amount.baseValue, market.actualSellAmount.currentValue], [5, 4]);
    });

    describe('(fixed) after an upgrade the "insufficient input" alert follows the new inputs', () => {
        function runOutAfterUpgrade() {
            const { buildings: [smith], storages, storage } = makeWorkshop({
                buildings: [[Toolmaker, 4]], stock: { stone: 100, wood: 100, iron: 100, coal: 100 },
            });
            smith.upgrade(storages, true);
            takeAll(storage(iron));
            return smith;
        }
        test('an alert as soon as the iron runs out', () => {
            expect(runOutAfterUpgrade().alerts).toHaveLength(1);
        });
    });

    describe('(fixed) the order of upgrading doesn\'t decide who gets a scarce input', () => {
        function upgradeBoth(...order) {
            const { buildings, storages, storage } = makeWorkshop({
                buildings: [[WeaponMaker, 4], [Toolmaker, 4]], stock: { coal: 100, wood: 100 },
            });
            order.forEach(i => buildings[i].upgrade(storages, true));
            storage(iron).oneOffSupply(2, 'test'); // The weapon maker wants 2, the toolmaker wants 4
            return buildings.map(satisfied);
        }
        test('the same result in either order', () => {
            expectNumbers(upgradeBoth(1, 0), upgradeBoth(0, 1));
        });

        function upgradeAndDowngrade() {
            const { buildings, storages } = makeWorkshop({ buildings: [[WeaponMaker, 4], [Toolmaker, 4]], stock: { stone: 100, wood: 2 } });
            const before = buildings.map(satisfied);
            buildings[0].upgrade(storages, true);
            buildings[0].downgrade(storages);
            return { before, after: buildings.map(satisfied) };
        }
        test('an upgrade that is undone leaves everything as it was', () => {
            const { before, after } = upgradeAndDowngrade();
            expectNumbers(after, before);
        });
    });

    test('(fixed) the starting resources of a scenario are shared out at once', () => {
        const { settlement } = makeVillage({ population: 40, stock: { food: 10, coal: 5 } });
        const { allocator } = settlement.resourceStorages[0];
        const shown = () => allocator.users.map(user => user.proportion.currentValue);
        const before = shown();
        allocator.lastInputs = null;
        allocator.update();
        expectNumbers(shown(), before);
    });

    describe('(fixed) changes of less than 0.002% of a large stock are kept', () => {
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
        test('it adds up', () => {
            expectNumbers(trickle(), [99999, 99999, 100004.7]);
        });
    });

    describe('(fixed) the tooltip of the stock says what it was used for', () => {
        const explainBuild = () => {
            const { buildings: [farm], storages, storage } = makeWorkshop({ buildings: [[Farm, 0]], stock: { wood: 5, labourTime: 5 } });
            farm.build(storages);
            return storage(wood).amount.baseValueExplanations;
        };
        test('it says what was built', () => {
            expect(explainBuild()).toEqual(['Turn start + build farm']);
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

    const readSalesOf = market => [market.overflowSold.currentValue, market.overflowLost.currentValue];

    describe('(decided) a delivery that does not fit is sold, like production that does not fit', () => {
        test('the next day, and once', () => {
            const village = makeQuietVillage({ stock: { iron: 395 } });
            const { storage, game, marketFor } = village;
            const { amount, supply } = storage(iron);
            storage(iron).deliver(10, 'test');
            expect(amount.baseValue).toBe(400);
            expectNumbers(readSalesOf(marketFor(iron)), [5, 0]);
            const income = 5 * marketFor(iron).marketSellPrice.currentValue;
            expect(game.treasury.currentValue).toBeCloseTo(1000 + income);
            [1, 2].forEach(() => {
                nextDay(village);
                expectNumbers([amount.baseValue, supply.variable.currentValue, ...readSalesOf(marketFor(iron))], [400, 0, 0, 0]);
                expect(game.treasury.baseValue).toBeCloseTo(1000 + income);
            });
        });
        test('up to the trade limit, and the rest is lost', () => {
            const { storage, marketFor, settlement } = makeQuietVillage({ stock: { iron: 400 } });
            storage(iron).deliver(100, 'test');
            const limit = settlement.market.tradeLimit.currentValue;
            expectNumbers(readSalesOf(marketFor(iron)), [limit, 100 - limit]);
        });
        test('what does not fit can still be used that day', () => {
            const village = makeQuietVillage({ stock: { food: 900 } });
            const { storage, marketFor } = village;
            storage(food).deliver(45, 'test'); // 40 people eat first
            expectNumbers(readSalesOf(marketFor(food)), [5, 0]);
            nextDay(village);
            expect(storage(food).amount.baseValue).toBe(900);
        });
        test('two deliveries on one day add up', () => {
            const { storage, marketFor } = makeQuietVillage({ stock: { iron: 400 } });
            storage(iron).deliver(3, 'test');
            storage(iron).deliver(4, 'test');
            expectNumbers(readSalesOf(marketFor(iron)), [7, 0]);
        });
    });

    test('weapons of disarmed soldiers that do not fit are lost', () => {
        // Why: only trade agreements use deliver(), the rest uses oneOffSupply()
        const { storage, settlement, marketFor } = makeQuietVillage({ stock: { ironWeaponry: 5 } });
        settlement.armSoldiers(ironSpears, 5);
        storage(ironWeaponry).oneOffSupply(98, 'test'); // There is room for 100
        settlement.disarmSoldiers(ironSpears, 5);
        expect(storage(ironWeaponry).amount.baseValue).toBe(100);
        expectNumbers(readSalesOf(marketFor(ironWeaponry)), [0, 0]);
    });

    describe('(decided) overflow is sold, but it counts for the trade limit', () => {
        const setUp = overflow => {
            const village = makeQuietVillage({ stock: { iron: 400 } });
            supplyTo(village.storage(iron), overflow);
            const market = village.marketFor(iron);
            const limit = 40 * village.settlement.market.marketAmountFactor.currentValue;
            const readSales = () => [market.actualSellAmount, market.overflowSold, market.overflowLost].map(v => v.currentValue);
            return { ...village, market, limit, readSales };
        };
        test('what fits in the limit is all sold', () => {
            const { readSales, limit } = setUp(5);
            expect(limit).toBeGreaterThan(5);
            expectNumbers(readSales(), [0, 5, 0]);
        });
        test('the rest is lost', () => {
            const village = setUp(100);
            const { readSales, limit, market, game, storage } = village;
            expect(limit).toBeLessThan(20);
            expectNumbers(readSales(), [0, limit, 100 - limit]);
            const income = limit * market.marketSellPrice.currentValue;
            expect(market.autoSellIncome.currentValue).toBeCloseTo(income);
            nextDay(village);
            expect(game.treasury.baseValue).toBeCloseTo(1000 + income);
            expect(storage(iron).amount.baseValue).toBe(400);
        });
        test('normal sales go first, and together they sell as much as overflow alone', () => {
            const { readSales, limit, market } = setUp(100);
            setValue(market.desiredSellProp, 0.1);
            expectNumbers(readSales(), [4, limit - 4, 96 - (limit - 4)]);
            setValue(market.desiredSellProp, 5);
            expectNumbers(readSales(), [limit, 0, 100 - limit]);
        });
        test('a better trade factor raises the limit', () => {
            const { readSales, limit, settlement } = setUp(100);
            setValue(settlement.tradeFactor, settlement.tradeFactor.baseValue + 0.5);
            expect(readSales()[1]).toBeGreaterThan(limit * 1.2);
        });
        test('being bankrupt doesn\'t matter', () => {
            const { readSales, game } = setUp(5);
            setValue(game.treasury, -10);
            expectNumbers(readSales(), [0, 5, 0]);
        });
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

    test('(decided) among equals, everyone gets the same proportion of what they want', () => {
        const { storage } = makeStorage();
        storage.oneOffSupply(10, 'test');
        const [first, second] = [demandFrom(storage, 10), demandFrom(storage, 30)];
        expectNumbers([first.received, second.received], [2.5, 7.5]);
        first.remove();
        const firstAgain = demandFrom(storage, 10);
        expectNumbers([second.received, firstAgain.received], [7.5, 2.5]);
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
