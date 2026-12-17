/**
 * Helpers shared by the tests of the resource system (resource, production, resource_flow and
 * resource_quirks). This is not a test file itself.
 */

import Game from '../game';
import { Timer } from '../timer';
import { Variable } from '../variable/variable';
import { VariableModifier } from '../variable/modifier';
import { addition, max, min, multiplication } from '../UIUtils';
import { ResourceAllocator, usePriority } from './allocation';
import { Resource, Resources, ResourceStorage } from './resource';

/** Call once at the top of a test file. jsdom has no object URLs, and no real time should pass. */
export function setUpEnvironment() {
    beforeAll(() => {
        global.URL.createObjectURL = () => 'blob:mock';
        global.URL.revokeObjectURL = () => {};
        jest.useFakeTimers();
    });
    beforeEach(() => {
        ['log', 'warn', 'error'].forEach(level => jest.spyOn(console, level).mockImplementation(() => {}));
    });
    afterEach(() => {
        // Variable catches errors from its subscribers and only logs them, so they would go unnoticed
        const errors = console.error.mock.calls.map(args => args.join(' '));
        jest.restoreAllMocks();
        expect(errors).toEqual([]);
    });
    afterAll(() => {
        jest.useRealTimers();
    });
}

// ─── One storage by itself ────────────────────────────────────────────────────

/** A ResourceStorage without a settlement. `props` are those of Resource, plus `size` (of the storage building). */
export function makeStorage({ size = 1, ...props } = {}) {
    const clock = new Timer({ name: 'test clock', every: 1000 });
    const resource = new Resource({ name: 'test resource', storageMultiplier: 1000, productionRatio: 1, ...props });
    const sizeVariable = new Variable({ name: 'storage size', startingValue: size });
    return { clock, resource, size: sizeVariable, storage: new ResourceStorage({ resource, size: sizeVariable, gameClock: clock }) };
}

/** Adds a demand for the proportion `desired` of `amount`. */
export function demandFrom(storage, amount, { priority = 1, desired = 1, name = 'test' } = {}) {
    const total = new Variable({ name: `${name} total`, startingValue: amount });
    const desiredProp = new Variable({ name: `${name} desired`, startingValue: desired });
    const wanted = new Variable({ name: `${name} wanted`, startingValue: 0, modifiers: [
        new VariableModifier({ variable: total, type: addition }), new VariableModifier({ variable: desiredProp, type: multiplication }),
    ] });
    const { available, proportion } = storage.addDemand(name, wanted, priority);
    return {
        total, desiredProp,
        /** The amount that it gets */
        get received() { return wanted.currentValue * proportion.currentValue; },
        /** The proportion of `amount` that it could have got */
        get possible() { return Math.min(1, available.currentValue / total.currentValue); },
        remove: () => storage.removeDemand(wanted),
    };
}

export function supplyTo(storage, amount) {
    const supply = new Variable({ name: 'test supply', startingValue: amount });
    storage.addSupply(supply);
    return supply;
}

export const setValue = (variable, value) => variable.setNewBaseValue(value, 'test');

// ─── A few buildings with storages, but no settlement ─────────────────────────

/**
 * Every storage, and real buildings that always work at productivity 1. Nobody lives there, so only the
 * buildings (and what a test adds) use anything.
 * `buildings`: [[BuildingClass, workers], ...], in the order in which they are added.
 * `stock`: amount of each resource, by its key in Resources. What isn't mentioned is 0.
 */
export function makeWorkshop({ buildings, stock = {}, storageSize = 10 }) {
    const clock = new Timer({ name: 'test clock', every: 1000 });
    const size = new Variable({ name: 'storage size', startingValue: storageSize });
    const allocator = new ResourceAllocator(clock);
    const storages = Object.values(Resources).map(resource => new ResourceStorage({ resource, size, gameClock: clock, allocator }));
    const storage = resource => storages.find(s => s.resource === resource);
    storages.filter(s => s.cumulates).forEach(s => setValue(s.amount, 0));
    const built = buildings.map(([BuildingClass, workers]) => {
        const building = new BuildingClass({ startingSize: 10, productivityModifiers: [], resourceStorages: storages });
        building.setNewFilledJobs(workers);
        return building;
    });
    Object.entries(stock).forEach(([key, amount]) => storage(Resources[key]).oneOffSupply(amount, 'test'));
    return {
        clock, storages, storage, buildings: built,
        stock: resource => storage(resource).amount.baseValue,
        /** What the resource will be after today */
        expected: resource => storage(resource).amount.currentValue,
    };
}

/** How much of each input a building takes today, by resource name */
export function inputsTaken(building) {
    return Object.fromEntries(building.inputResources.map(input => {
        const needed = building.theoreticalProduction.currentValue * input.multiplier / building.efficiency.currentValue;
        return [input.resource.name, needed * building.minPropDemandSatisfied.currentValue];
    }));
}

/** How much of each input today's production of a building is made of, by resource name */
export function inputsUsed(building) {
    return Object.fromEntries(building.inputResources.map(input =>
        [input.resource.name, building.totalProduction.currentValue * input.multiplier / building.efficiency.currentValue]
    ));
}

// ─── A whole game ─────────────────────────────────────────────────────────────

/** A replacement for Math.random that always gives the same numbers (mulberry32) */
export function seededRandom(seed) {
    let state = seed;
    return () => {
        state = (state + 0x6D2B79F5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Run fn with a seeded Math.random, then put the real one back. */
export function withSeededRandom(seed, fn) {
    const realRandom = Math.random;
    Math.random = seededRandom(seed);
    try {
        return fn();
    } finally {
        Math.random = realRandom;
    }
}

/**
 * A real game without random events. Returns the player's settlement with some shortcuts.
 * `sizes`: size of each building, by name. `stock`: amount of each resource, by name.
 * `workers`: workers in each building, by name. Without it the game assigns them.
 * `freezePopulation`: nobody is born, moves or dies, so that a change of demand has one cause fewer.
 */
export function makeVillage({ terrain = 'NoTerrain', population = 40, sizes = {}, stock = {}, workers, freezePopulation = false, seed = 1 } = {}) {
    return withSeededRandom(seed, () => {
        const game = new Game({
            id: 'resourceTest', playerTerrain: terrain, startingPopulation: population, startingTreasury: 1000,
            skipTraitSelection: true, eventBanUntilDay: 1e9, startingBuildingSizes: sizes, startingResources: stock,
        });
        const settlement = game.settlements[0];
        const building = BuildingClass => settlement.getBuildingByName(BuildingClass.name);
        const storage = resource => settlement.resourceStorages.find(s => s.resource === resource);
        if (freezePopulation) {
            const one = new Variable({ name: 'frozen', startingValue: 1 });
            [min, max].forEach(type => settlement.populationSizeChange.addModifier(
                new VariableModifier({ variable: one, type, customPriority: 1000 })
            ));
        }
        if (workers) {
            settlement.resourceBuildings.forEach(b => b.setNewFilledJobs(workers[b.name] || 0));
        }
        return {
            game, settlement, building, storage,
            marketFor: resource => settlement.market.marketResources.find(m => m.resource === resource),
        };
    });
}

/** Next day, with a random harvest that depends only on `seed` and the day */
export function nextDay({ game }, seed = 1) {
    game.gameClock.forceStops = []; // The harvest can ask for a choice
    withSeededRandom(seed * 1000 + game.gameClock.currentValue, () => game.gameClock.forceTick());
}

/**
 * Where every unit of a resource comes from and goes to today, read from the buildings, the rations and the
 * market rather than from the storage itself.
 */
export function readLedger(settlement, storage) {
    const { resource } = storage;
    const sum = values => values.reduce((total, value) => total + (value || 0), 0);
    const market = settlement.market.marketResources.find(m => m.resource === resource);
    return {
        produced: sum(settlement.resourceBuildings.filter(b => b.outputResource === resource).map(b => b.totalProduction.currentValue)),
        used: sum(settlement.resourceBuildings.map(b => inputsUsed(b)[resource.name])),
        taken: sum(settlement.resourceBuildings.map(b => inputsTaken(b)[resource.name])),
        eaten: sum(storage.demands.filter(demand => demand.user.priority === usePriority.citizens).map(demand => demand.taken.currentValue)),
        sold: market ? market.actualSellAmount.currentValue : 0,
        bought: market ? market.buyAmount.currentValue : 0,
        overflow: storage.expectedExcess.currentValue,
    };
}

/** Calls onBank(storage, ledger, before, after) whenever a storage of the settlement adds the day's change to its stock. */
export function watchBanking(settlement, onBank) {
    settlement.resourceStorages.filter(storage => storage.cumulates).forEach(storage => {
        const { amount } = storage;
        const aggregate = amount.aggregate;
        amount.aggregate = function () {
            const ledger = readLedger(settlement, storage);
            const before = amount.baseValue;
            aggregate.call(amount);
            onBank(storage, ledger, before, amount.baseValue);
        };
    });
}

// ─── Known bugs ───────────────────────────────────────────────────────────────

/**
 * A test of how something should work, but doesn't yet. Passes as long as an expectation in it fails, and
 * fails once it is fixed. Then change knownBug(...) to test(...), and delete the "today" test next to it.
 * (test.failing does this, but only from Jest 28, and we have 27.) Any other error still fails the test.
 */
export function knownBug(name, fn) {
    test(`KNOWN BUG, should be: ${name}`, () => {
        try {
            fn();
        } catch (error) {
            if (error.matcherResult) return;
            throw error;
        }
        throw Error('This works now. Change knownBug(...) to test(...), and delete the test of the old behaviour.');
    });
}
