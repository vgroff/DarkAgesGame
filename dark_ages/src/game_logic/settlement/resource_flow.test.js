/**
 * resource_flow.test.js
 *
 * Follows the goods of a real settlement in a real Game for many days: nothing may appear or disappear.
 *
 * Everything here is how it SHOULD work, so these tests must survive a rework of the resource system.
 * The odd behaviour of today is in resource_quirks.test.js. To keep clear of it, no village here has a
 * working tavern together with a scarce brewery, and nobody looks at what was shown the day before while
 * something runs out.
 */

import {
    Apothecary, Bowyer, Brewery, CharcoalKiln, Church, ConstructionSite, Farm, Housing, IronMine, Library, LumberjacksHut, Quarry,
    Stonecutters, Storage, Tavern, Toolmaker, WeaponMaker,
} from './building';
import { Resources } from './resource';
import { makeVillage, nextDay, readLedger, seededRandom, setUpEnvironment, setValue, watchBanking } from './resourceTestHelpers';

setUpEnvironment();

const { beer, coal, food, iron, stone, wood } = Resources;

const SIZES = {
    [Farm.name]: 12, [Housing.name]: 9, [Storage.name]: 3, [Brewery.name]: 2, [Tavern.name]: 2, [Quarry.name]: 2, [Stonecutters.name]: 2,
    [Toolmaker.name]: 2, [WeaponMaker.name]: 2, [Bowyer.name]: 1, [CharcoalKiln.name]: 4, [LumberjacksHut.name]: 4, [IronMine.name]: 1,
    [Apothecary.name]: 3, [Church.name]: 1,
};
const FULL_STORAGES = {
    food: 1000, coal: 500, 'medicinal herbs': 500, beer: 500, wood: 500, stone: 400, iron: 500, 'stone bricks': 500, 'labour time': 5000,
};

/** Adds up to a description of everything that is wrong with a storage, compared to what went in and out. */
function findProblems(storage, { produced, bought, used, taken, eaten, sold }, before, after) {
    const available = before + produced + bought;
    const left = available - taken - eaten - sold;
    const limit = storage.resource.storageMultiplier ? storage.totalStorage.currentValue : Infinity;
    const tolerance = 5e-3 * Math.max(1, available); // Variables that influence each other don't always settle exactly
    return Object.entries({
        'not a number': ![before, after, available, left].every(Number.isFinite),
        'negative stock': after < 0,
        'more than fits': after > limit + tolerance,
        'more used than there was': left < -tolerance,
        'stock does not add up': Math.abs(after - Math.min(left, limit)) > tolerance,
        'output without input, or input without output': Math.abs(taken - used) > tolerance,
    }).filter(([, isWrong]) => isWrong).map(([problem]) => problem);
}

// ─── A player who does all kinds of things ────────────────────────────────────

/** One random thing that a player can do. Doesn't touch the tavern. */
function doSomething({ settlement }, random) {
    const pick = list => list[Math.floor(random() * list.length)];
    const building = pick(settlement.resourceBuildings.filter(b => b.name !== Tavern.name));
    const market = pick(settlement.market.marketResources);
    const actions = {
        'move workers': () => {
            const hired = Math.max(0, settlement.unemployed.currentValue);
            building.setNewFilledJobs(Math.min(Math.floor(random() * 12), building.filledJobs.currentValue + hired));
        },
        'build': () => settlement.addToBuildingSize(building, 1),
        'demolish': () => settlement.addToBuildingSize(building, -1),
        'upgrade': () => {
            building.upgrades.forEach(upgrade => { upgrade.unlocked = true; });
            settlement.upgradeBuilding(building, 1);
        },
        'downgrade': () => settlement.upgradeBuilding(building, -1),
        'buy': () => setValue(market.buyProp, random() * 0.3),
        'sell': () => setValue(market.desiredSellProp, random() * 0.5),
        'ration': () => setValue(pick(settlement.rationsDemanded), 0.5 + random() / 2),
    };
    const name = pick(Object.keys(actions));
    actions[name]();
    return `${name} (${building.name}, ${market.resource.name})`;
}

describe.each(['NoTerrain', 'Farmlands', 'Woodlands', 'Marshlands', 'Mountains'])('%s', terrain => {
    // [inhabitants, stock of each resource at the start, random seed]
    test.each([
        ['a village with full storages', 90, FULL_STORAGES, 1],
        ['a village that runs out of things', 90, { food: 600, coal: 300, wood: 30, stone: 20, iron: 10 }, 2],
        ['a hamlet with nothing', 25, { food: 0, wood: 0, stone: 0, iron: 0, 'stone bricks': 0 }, 3],
    ])('all goods are accounted for in %s', (_, population, stock, seed) => {
        const days = 24;
        const village = makeVillage({ terrain, population, sizes: SIZES, stock, seed });
        const { settlement, game } = village;
        village.building(Tavern).setNewFilledJobs(0);
        const random = seededRandom(seed);
        const problems = [];
        let done = [];
        let banked = 0;
        watchBanking(settlement, (storage, ledger, before, after) => {
            banked += 1;
            findProblems(storage, ledger, before, after).forEach(problem => problems.push(
                `day ${game.gameClock.currentValue}, ${storage.resource.name}: ${problem} (${before} -> ${after}, ${JSON.stringify(ledger)}) after ${done}`
            ));
        });
        for (let day = 0; day < days; day++) {
            done = [1, 2, 3].map(() => doSomething(village, random));
            nextDay(village, seed);
        }
        expect(problems).toEqual([]);
        expect(banked).toBe(days * settlement.resourceStorages.filter(storage => storage.cumulates).length);
        expect(Number.isFinite(game.treasury.currentValue)).toBe(true);
    });
});

// ─── Nothing runs out ─────────────────────────────────────────────────────────

/** Everyone has work, and there is enough of everything for weeks */
function makeRichVillage(options) {
    const village = makeVillage({
        population: 80, sizes: SIZES, stock: FULL_STORAGES, freezePopulation: true, ...options,
        workers: {
            [Farm.name]: 40, [Brewery.name]: 4, [Tavern.name]: 1, [CharcoalKiln.name]: 8, [LumberjacksHut.name]: 8, [Stonecutters.name]: 2,
            [Quarry.name]: 3, [Toolmaker.name]: 2, [WeaponMaker.name]: 1, [Apothecary.name]: 5, [ConstructionSite.name]: 4, [Library.name]: 2,
        },
    });
    nextDay(village); // On day 1 happiness and health jump
    return village;
}

describe('when nothing runs out', () => {
    test('tomorrow brings exactly the stock and the gold that were shown today', () => {
        const village = makeRichVillage();
        const { settlement, game, marketFor } = village;
        setValue(marketFor(iron).buyProp, 0.2);
        setValue(marketFor(food).desiredSellProp, 0.1);
        setValue(marketFor(wood).desiredSellProp, 0.05);
        const storages = settlement.resourceStorages.filter(storage => storage.cumulates);
        for (let day = 0; day < 12; day++) {
            const shown = storages.map(storage => storage.amount.currentValue);
            const gold = game.treasury.currentValue;
            const overflow = settlement.market.totalAutoSellIncome.currentValue;
            nextDay(village);
            storages.forEach((storage, i) => {
                const error = Math.abs(storage.amount.baseValue - shown[i]) / Math.max(1, shown[i]);
                expect([storage.resource.name, error < 1e-4]).toEqual([storage.resource.name, true]);
            });
            // Overflow has its own quirks
            if (overflow === 0 && settlement.market.totalAutoSellIncome.currentValue === 0) {
                expect(game.treasury.baseValue).toBeCloseTo(gold);
            }
        }
    });

    test('trade moves the same amount of goods and gold', () => {
        const village = makeRichVillage();
        const { storage, marketFor, game } = village;
        const before = { iron: storage(iron).amount.currentValue, wood: storage(wood).amount.currentValue, gold: game.treasury.currentValue };
        setValue(marketFor(wood).desiredSellProp, 0.1);
        storage(iron).oneOffDemand(100, 'test');
        setValue(marketFor(iron).buyProp, 0.2);
        expect(storage(wood).amount.currentValue).toBeCloseTo(before.wood - 8);
        expect(storage(iron).amount.currentValue).toBeCloseTo(before.iron - 100 + 16);
        expect(game.treasury.currentValue).toBeCloseTo(
            before.gold + 8 * marketFor(wood).marketSellPrice.currentValue - 16 * marketFor(iron).marketBuyPrice.currentValue
        );
    });

    test('everyone eats a full ration, or what they are told to', () => {
        const { settlement, storage } = makeRichVillage();
        const rationOf = resource => settlement.rationsDemanded[settlement.rationResources.indexOf(resource)];
        expect(readLedger(settlement, storage(food)).eaten).toBeCloseTo(80);
        expect(readLedger(settlement, storage(beer)).eaten).toBeCloseTo(80);
        setValue(rationOf(food), 0.75);
        setValue(rationOf(beer), 0);
        expect(readLedger(settlement, storage(food)).eaten).toBeCloseTo(60);
        expect(readLedger(settlement, storage(beer)).eaten).toBeCloseTo(0);
    });

    test('what happens in one settlement does not touch the stock of another', () => {
        const village = makeRichVillage();
        const other = village.game.settlements[1];
        const readOther = () => other.resourceStorages.map(storage => storage.amount.currentValue);
        const before = readOther();
        village.settlement.resourceBuildings.forEach(building => building.setNewFilledJobs(0));
        village.storage(food).oneOffDemand(1e6, 'test');
        setValue(village.marketFor(coal).desiredSellProp, 0.4);
        expect(readOther()).toEqual(before);
    });
});

// ─── The order of clicks ──────────────────────────────────────────────────────

describe('the same changes in another order give the same result', () => {
    const setWorkers = (BuildingClass, workers) => ({ building }) => building(BuildingClass).setNewFilledJobs(workers);
    const changeSize = (BuildingClass, direction) => ({ building, settlement }) => settlement.addToBuildingSize(building(BuildingClass), direction);
    const buy = (resource, prop) => ({ marketFor }) => setValue(marketFor(resource).buyProp, prop);
    const sell = (resource, prop) => ({ marketFor }) => setValue(marketFor(resource).desiredSellProp, prop);
    const woodworkers = [
        setWorkers(Farm, 30), setWorkers(LumberjacksHut, 4), setWorkers(Quarry, 2), setWorkers(Stonecutters, 4),
        setWorkers(Toolmaker, 2), setWorkers(WeaponMaker, 2), setWorkers(Bowyer, 1), setWorkers(CharcoalKiln, 8),
    ];

    /** Everything that a player would notice */
    const readState = ({ settlement, game }) => Object.fromEntries([
        ...settlement.resourceStorages.map(storage => [storage.resource.name, storage.amount.currentValue]),
        ...settlement.resourceBuildings.map(building => [`made by ${building.name}`, building.totalProduction.currentValue]),
        ['population', settlement.populationSizeExternal.currentValue],
        ['happiness', settlement.happiness.currentValue],
        ['health', settlement.health.currentValue],
        ['productivity', settlement.generalProductivity.currentValue],
        ['gold', game.treasury.currentValue],
    ]);

    function shuffle(list, random) {
        const result = [...list];
        for (let i = result.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [result[i], result[j]] = [result[j], result[i]];
        }
        return result;
    }

    function expectSameState(actual, expected) {
        const different = Object.keys(expected).filter(key => Math.abs(actual[key] - expected[key]) > 1e-3 * Math.max(1, Math.abs(expected[key])));
        expect(different.map(key => `${key}: ${actual[key]} instead of ${expected[key]}`)).toEqual([]);
    }

    test.each([
        ['workers, with plenty of everything', FULL_STORAGES, woodworkers],
        ['workers, with little wood', { ...FULL_STORAGES, wood: 3 }, woodworkers],
        ['workers, with little wood and stone', { ...FULL_STORAGES, wood: 5, stone: 2 }, woodworkers],
        ['workers, with enough beer and food', { ...FULL_STORAGES, beer: 0 }, [
            setWorkers(Farm, 30), setWorkers(Brewery, 6), setWorkers(Tavern, 2), setWorkers(CharcoalKiln, 3), setWorkers(Apothecary, 3),
        ]],
        ['trade and rations', { ...FULL_STORAGES, wood: 20 }, [
            setWorkers(CharcoalKiln, 6), setWorkers(LumberjacksHut, 4), sell(wood, 0.3), buy(stone, 0.2), sell(coal, 0.2),
            ({ settlement }) => setValue(settlement.rationsDemanded[0], 0.7),
        ]],
        ['building and demolishing', FULL_STORAGES, [
            setWorkers(CharcoalKiln, 6), setWorkers(LumberjacksHut, 4), changeSize(Farm, 1), changeSize(Brewery, 1), changeSize(Quarry, 1),
            changeSize(LumberjacksHut, 1), changeSize(Bowyer, -1), changeSize(Housing, 1),
        ]],
    ])('%s', (_, stock, changes) => {
        const random = seededRandom(5);
        const orders = [changes, [...changes].reverse(), shuffle(changes, random), shuffle(changes, random)];
        const results = orders.map(order => {
            const village = makeVillage({ population: 90, sizes: SIZES, stock: FULL_STORAGES, workers: {} });
            nextDay(village);
            nextDay(village); // On the first two days the population is frozen
            Object.entries(stock).forEach(([name, amount]) => {
                const storage = village.settlement.resourceStorages.find(s => s.resource.name === name);
                storage.oneOffDemand(storage.amount.baseValue, 'test');
                storage.oneOffSupply(amount, 'test');
            });
            order.forEach(change => change(village));
            const now = readState(village);
            for (let day = 0; day < 4; day++) nextDay(village);
            return { now, later: readState(village) };
        });
        results.slice(1).forEach(({ now, later }) => {
            expectSameState(now, results[0].now);
            expectSameState(later, results[0].later);
        });
    });
});
