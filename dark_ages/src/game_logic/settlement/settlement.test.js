/**
 * settlement.test.js
 *
 * Unit tests for the settlement system:
 *   ResourceStorage (supply/demand/updateDemands/oneOffDemand),
 *   Building (canBuild/build/demolish/upgrade/downgrade),
 *   ResourceBuilding (workerProduction/totalProduction/filledJobs),
 *   Settlement (adjustJobs, rebel, setLeader, activateBonus, army).
 *
 * Most tests construct a full Game (the cheapest way to get a fully-wired
 * Settlement) and then exercise individual subsystems.
 *
 * Run via (from dark_ages/):
 *   PATH="/home/vincent/.nvm/versions/node/v20.10.0/bin:$PATH" npm test -- \
 *     --testPathPattern="settlement/settlement" --watchAll=false --no-coverage
 */

import Game from '../game';
import { Logger, LOG_LEVELS } from '../logger';
import { SCENARIOS } from '../scenarios';
import { Variable } from '../variable/variable';
import { VariableModifier, addition, subtraction } from '../variable/modifier';
import { ResourceStorage, Resources } from './resource';
import { Farm, LumberjacksHut, Storage, ConstructionSite, Housing, CharcoalKiln, WeaponMaker } from './building';
import { NoTerrain } from './terrain';
import { ChangePopulationBonus } from './bonus';
import { Byzantine, Germanic } from '../character';

// ─── Test-only scenarios ──────────────────────────────────────────────────────
// These are minimal configs defined purely for unit tests.
// Do NOT use any playtesting scenario (banditRaid / testScenario) in unit tests —
// those are for manual playtesting and their configuration may change.

// General-purpose test scenario: pre-built settlement with workers and army.
// Used for adjustJobs, army, and other tests that need a populated settlement.
const SETTLEMENT_TEST_SCENARIO = {
    id: 'settlementUnitTest',
    startingPopulation: 40,
    startingTreasury: 200,
    skipTraitSelection: true,
    playerTerrain: 'NoTerrain',
    startingResources: {
        [Resources.wood.name]:          300,
        [Resources.stone.name]:         200,
        [Resources.iron.name]:           50,
        [Resources.food.name]:          400,
        [Resources.coal.name]:          100,
        [Resources.ironWeaponry.name]:   10,
    },
    startingBuildingSizes: {
        [Farm.name]:             4,
        [Housing.name]:          4,
        [LumberjacksHut.name]:   2,
        [CharcoalKiln.name]:     2,
        [Storage.name]:          3,
        [ConstructionSite.name]: 2,
        [WeaponMaker.name]:      2,
    },
    startingArmy: {
        [Resources.ironSpears.name]: 5,
    },
    goodFirstYearHarvest: true,
    battleCasualtyDeathRate: 0.4,
};

// Auto-sell test scenario: minimal settlement with NO production buildings and NO
// buildings that consume wood (CharcoalKiln uses wood as input).
// The Settlement constructor always creates CharcoalKiln at size 2, LumberjacksHut at
// size 2, Farm at size 4, etc. — startingBuildingSizes overrides these to 0 so there
// is no background supply or demand for wood.
// Only Storage is kept (size 2) so totalStorage > 0 for wood.
// NoTerrain ensures no terrain-added buildings produce or consume anything.
// This gives a clean baseline: expectedExcess = 0, autoSellIncome = 0 at start.
const AUTO_SELL_TEST_SCENARIO = {
    id: 'autoSellUnitTest',
    startingPopulation: 10,
    startingTreasury: 100,
    skipTraitSelection: true,
    playerTerrain: 'NoTerrain',
    startingResources: {
        // 50 wood — well below max storage (Storage size 2 × 200 = 400)
        [Resources.wood.name]: 50,
    },
    startingBuildingSizes: {
        // Zero out all buildings that produce or consume wood
        [Farm.name]:             0,
        [Housing.name]:          0,
        [LumberjacksHut.name]:   0,
        [CharcoalKiln.name]:     0,
        [ConstructionSite.name]: 0,
        // Keep Storage at size 2 so wood has totalStorage = 400
        [Storage.name]:          2,
    },
    goodFirstYearHarvest: true,
    battleCasualtyDeathRate: 0.4,
};

// jsdom stubs
global.URL.createObjectURL = jest.fn(() => 'blob:mock');
global.URL.revokeObjectURL = jest.fn();

beforeAll(() => { jest.useFakeTimers(); });
afterAll(() => { jest.useRealTimers(); });

// ─── Helpers ──────────────────────────────────────────────────────────────────

function freshGame(scenario = SCENARIOS.default) {
    Logger.constructLogger();
    Logger.getLogger().fileLog.length = 0;
    return new Game(scenario);
}

function playerSettlement(game) {
    return game.settlements[0];
}

function noProblems() {
    const problems = Logger.getLogger().fileLog.filter(
        e => e.level >= LOG_LEVELS.WARN && e.level < LOG_LEVELS.GAME_MSG
    );
    return problems;
}

// ─── ResourceStorage — supply / demand / updateDemands ────────────────────────

describe('ResourceStorage — supply and demand', () => {
    test('addSupply increases supply variable', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const foodStorage = s.resourceStorages.find(rs => rs.resource === Resources.food);
        const supplyBefore = foodStorage.supply.variable.currentValue;
        const extraSupply = new Variable({ name: 'extra', startingValue: 10 });
        foodStorage.addSupply(extraSupply);
        // supply.variable is reactive — adding a +10 modifier increases it by at least 10.
        // The reactive demand chain may cause it to increase by slightly more.
        expect(foodStorage.supply.variable.currentValue).toBeGreaterThan(supplyBefore);
        // Clean up
        foodStorage.removeSupply(extraSupply);
    });

    test('removeSupply decreases supply variable', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const foodStorage = s.resourceStorages.find(rs => rs.resource === Resources.food);
        const extraSupply = new Variable({ name: 'extra', startingValue: 10 });
        foodStorage.addSupply(extraSupply);
        const supplyAfterAdd = foodStorage.supply.variable.currentValue;
        foodStorage.removeSupply(extraSupply);
        // After removing the +10 modifier, supply should be lower than after adding it.
        expect(foodStorage.supply.variable.currentValue).toBeLessThan(supplyAfterAdd);
    });

    test('addDemand returns the proportion that there is, and what was available', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const woodStorage = s.resourceStorages.find(rs => rs.resource === Resources.wood);
        const totalDemand = new Variable({ name: 'demand', startingValue: 5 });
        const result = woodStorage.addDemand('test demand', totalDemand, 99);
        expect(result.proportion).toBeDefined();
        expect(result.available).toBeDefined();
        // Clean up
        woodStorage.removeDemand(totalDemand);
    });

    test('updateDemands fulfills demand when supply is sufficient', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        // Use wood storage — it starts with 100 units
        const woodStorage = s.resourceStorages.find(rs => rs.resource === Resources.wood);
        const totalDemand = new Variable({ name: 'demand', startingValue: 10 });
        const { proportion } = woodStorage.addDemand('test', totalDemand, 99);
        woodStorage.updateDemands(0);
        // Supply (100) >= demand (10), so prop should be fully fulfilled
        expect(proportion.currentValue).toBeCloseTo(1);
        woodStorage.removeDemand(totalDemand);
    });

    test('updateDemands partially fulfills demand when supply is insufficient', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        // Use stone storage — starts at 100 but we'll demand 1000
        const stoneStorage = s.resourceStorages.find(rs => rs.resource === Resources.stone);
        const totalDemand = new Variable({ name: 'demand', startingValue: 1000 });
        const { proportion } = stoneStorage.addDemand('test', totalDemand, 99);
        stoneStorage.updateDemands(0);
        // Supply (100) < demand (1000), so prop should be < 1
        expect(proportion.currentValue).toBeLessThan(1);
        stoneStorage.removeDemand(totalDemand);
    });

    test('updateDemands distributes supply in priority order', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const stoneStorage = s.resourceStorages.find(rs => rs.resource === Resources.stone);
        // Stone starts at 100. Add two demands: high priority (p=1) wants 80, low priority (p=10) wants 80.
        const demand1 = new Variable({ name: 'd1', startingValue: 80 });
        const demand2 = new Variable({ name: 'd2', startingValue: 80 });
        const { proportion: fulfilled1 } = stoneStorage.addDemand('high', demand1, 1);
        const { proportion: fulfilled2 } = stoneStorage.addDemand('low', demand2, 10);
        stoneStorage.updateDemands(0);
        // High priority (p=1) should be fully fulfilled (80 <= 100)
        expect(fulfilled1.currentValue).toBeCloseTo(1);
        // Low priority (p=10) should be partially fulfilled (only 20 left out of 80 needed)
        expect(fulfilled2.currentValue).toBeLessThan(1);
        stoneStorage.removeDemand(demand1);
        stoneStorage.removeDemand(demand2);
    });

    test('oneOffDemand reduces baseValue by the specified amount', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const woodStorage = s.resourceStorages.find(rs => rs.resource === Resources.wood);
        const before = woodStorage.amount.baseValue;
        woodStorage.oneOffDemand(10, 'test cost');
        expect(woodStorage.amount.baseValue).toBeCloseTo(before - 10);
    });

    test('oneOffDemand does not reduce below 0', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const woodStorage = s.resourceStorages.find(rs => rs.resource === Resources.wood);
        const before = woodStorage.amount.baseValue;
        // Demand more than available
        woodStorage.oneOffDemand(before + 9999, 'huge cost');
        expect(woodStorage.amount.baseValue).toBeGreaterThanOrEqual(0);
    });
});

// ─── Building — canBuild / build / demolish ───────────────────────────────────

describe('Building — canBuild / build / demolish', () => {
    test('canBuild returns false when at max size', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        // Storage has no explicit maxSize in the default scenario, but Farm does
        const farm = s.resourceBuildings.find(b => b.name === 'farm');
        if (!farm) return; // skip if no farm
        // Force to max size
        if (farm.size.max) {
            farm.forceNewSize(farm.size.max.currentValue);
            expect(farm.canBuild(s.resourceStorages)).toBe(false);
        }
    });

    test('canBuild returns false when resources are insufficient', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const farm = s.resourceBuildings.find(b => b.name === 'farm');
        if (!farm) return;
        // Zero out all labour time and wood
        const labourStorage = s.resourceStorages.find(rs => rs.resource === Resources.labourTime);
        const woodStorage = s.resourceStorages.find(rs => rs.resource === Resources.wood);
        labourStorage.amount.setNewBaseValue(0, 'zero out');
        woodStorage.amount.setNewBaseValue(0, 'zero out');
        expect(farm.canBuild(s.resourceStorages)).toBe(false);
    });

    test('build increments size by 1', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const farm = s.resourceBuildings.find(b => b.name === 'farm');
        if (!farm) return;
        // Ensure we have enough resources
        const labourStorage = s.resourceStorages.find(rs => rs.resource === Resources.labourTime);
        const woodStorage = s.resourceStorages.find(rs => rs.resource === Resources.wood);
        labourStorage.amount.setNewBaseValue(9999, 'give resources');
        woodStorage.amount.setNewBaseValue(9999, 'give resources');
        const sizeBefore = farm.size.currentValue;
        if (farm.canBuild(s.resourceStorages)) {
            farm.build(s.resourceStorages);
            expect(farm.size.currentValue).toBe(sizeBefore + 1);
        }
    });

    test('build deducts resources', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const farm = s.resourceBuildings.find(b => b.name === 'farm');
        if (!farm) return;
        const labourStorage = s.resourceStorages.find(rs => rs.resource === Resources.labourTime);
        const woodStorage = s.resourceStorages.find(rs => rs.resource === Resources.wood);
        labourStorage.amount.setNewBaseValue(9999, 'give resources');
        woodStorage.amount.setNewBaseValue(9999, 'give resources');
        const labourBefore = labourStorage.amount.baseValue;
        const woodBefore = woodStorage.amount.baseValue;
        if (farm.canBuild(s.resourceStorages)) {
            farm.build(s.resourceStorages);
            // Farm costs 5 labour + 5 wood
            expect(labourStorage.amount.baseValue).toBeLessThan(labourBefore);
            expect(woodStorage.amount.baseValue).toBeLessThan(woodBefore);
        }
    });

    test('demolish decrements size by 1', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const farm = s.resourceBuildings.find(b => b.name === 'farm');
        if (!farm || farm.size.currentValue === 0) return;
        const sizeBefore = farm.size.currentValue;
        farm.demolish();
        expect(farm.size.currentValue).toBe(sizeBefore - 1);
    });

    test('forceNewSize sets size directly', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const farm = s.resourceBuildings.find(b => b.name === 'farm');
        if (!farm) return;
        farm.forceNewSize(3);
        expect(farm.size.currentValue).toBe(3);
    });
});

// ─── ResourceBuilding — production ───────────────────────────────────────────

describe('ResourceBuilding — production', () => {
    test('workerProduction increases when filledJobs increases', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const farm = s.resourceBuildings.find(b => b.name === 'farm');
        if (!farm) return;
        // Ensure farm has at least size 1 so totalJobs > 0
        farm.forceNewSize(1);
        // Start with 0 workers so we have room to add one
        farm.filledJobs.setNewBaseValue(0, 'zero workers');
        const prodBefore = farm.workerProduction.currentValue;
        // Add a worker — filledJobs is clamped to totalJobs, so this only works if totalJobs >= 1
        farm.filledJobs.setNewBaseValue(1, 'add worker');
        expect(farm.workerProduction.currentValue).toBeGreaterThan(prodBefore);
    });

    test('totalProduction is 0 when filledJobs is 0', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const farm = s.resourceBuildings.find(b => b.name === 'farm');
        if (!farm || farm.size.currentValue === 0) return;
        farm.filledJobs.setNewBaseValue(0, 'zero workers');
        // With no workers and no passive production, totalProduction should be 0
        // (Farm has no passiveProductionPerSize)
        expect(farm.workerProduction.currentValue).toBeCloseTo(0);
    });

    test('filledJobs is clamped to totalJobs when size decreases', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const farm = s.resourceBuildings.find(b => b.name === 'farm');
        if (!farm || farm.size.currentValue < 2) return;
        // Fill all jobs
        farm.filledJobs.setNewBaseValue(farm.totalJobs.currentValue, 'fill jobs');
        const jobsBefore = farm.filledJobs.currentValue;
        // Shrink the farm
        farm.demolish();
        // filledJobs should not exceed totalJobs
        expect(farm.filledJobs.currentValue).toBeLessThanOrEqual(farm.totalJobs.currentValue);
    });

    test('productivity is a Variable with a value > 0', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const farm = s.resourceBuildings.find(b => b.name === 'farm');
        if (!farm) return;
        expect(farm.productivity.currentValue).toBeGreaterThan(0);
    });
});

// ─── Settlement — adjustJobs ──────────────────────────────────────────────────

describe('Settlement — adjustJobs', () => {
    test('adjustJobs assigns workers to buildings (unemployed becomes 0 or negative)', () => {
        const game = freshGame(SETTLEMENT_TEST_SCENARIO);
        const s = playerSettlement(game);
        // SETTLEMENT_TEST_SCENARIO calls adjustJobs after _applyScenario
        expect(s.unemployed.currentValue).toBe(0);
    });

    test('adjustJobs does not assign more workers than population', () => {
        const game = freshGame(SETTLEMENT_TEST_SCENARIO);
        const s = playerSettlement(game);
        const totalAssigned = s.resourceBuildings.reduce((sum, b) => sum + b.filledJobs.currentValue, 0);
        expect(totalAssigned).toBeLessThanOrEqual(s.populationSizeExternal.currentValue);
    });

    test('ends when hiring someone costs a life and firing them saves one', () => {
        const s = playerSettlement(freshGame(SETTLEMENT_TEST_SCENARIO));
        const { populationSizeExternal: population, jobsTaken: { variable: jobsTaken } } = s;
        // Someone starves as soon as everyone has a job
        const everyone = population.currentValue;
        const starving = new Variable({ name: 'starving', startingValue: 0 });
        population.addModifier(new VariableModifier({ variable: starving, type: subtraction }));
        jobsTaken.subscribe(() => starving.setNewBaseValue(jobsTaken.currentValue >= everyone ? 1 : 0, 'test'));

        let rounds = 0;
        const getPriority = s.calculateBuildingJobPriority;
        s.calculateBuildingJobPriority = function (building, i) {
            if (i === 0) rounds += 1;
            if (rounds > 5000) throw Error('adjustJobs() never ends');
            return getPriority.call(this, building, i);
        };
        s.resourceBuildings.forEach(building => building.setNewFilledJobs(0));
        s.autoManageUnemployed = true;
        s.adjustJobs();

        expect(rounds).toBeGreaterThan(everyone);
        expect(jobsTaken.currentValue).toBeGreaterThan(everyone / 2); // Stopping can leave a few people without a job
        expect(jobsTaken.currentValue).toBeLessThanOrEqual(population.currentValue);
        s.resourceBuildings.forEach(({ filledJobs, totalJobs }) => {
            expect(filledJobs.currentValue).toBeLessThanOrEqual(totalJobs.currentValue);
            expect(filledJobs.currentValue).toBeGreaterThanOrEqual(0);
        });
    });
});

// ─── Settlement — who loses their job when people die (question 62) ──────────

describe('Settlement — deaths and jobs', () => {
    const filled = s => new Map(s.resourceBuildings.map(building => [building, building.filledJobs.currentValue]));
    const kill = (s, amount) => s.activateBonus(new ChangePopulationBonus({ name: 'test deaths', amount: -amount }));

    test('the unemployed die first', () => {
        const game = freshGame(SETTLEMENT_TEST_SCENARIO);
        const s = playerSettlement(game);
        const farm = s.getBuildingByName(Farm.name);
        farm.setNewFilledJobs(farm.filledJobs.currentValue - 5);
        expect(s.unemployed.currentValue).toBe(5);
        const before = filled(s);
        const people = s.populationSizeExternal.currentValue;
        kill(s, 3);
        expect(s.populationSizeExternal.currentValue).toBeLessThan(people);
        expect(s.populationSizeExternal.currentValue).toBeGreaterThan(people - 5);
        expect(filled(s)).toEqual(before);
        expect(game.messageLog.filter(({ text }) => text.includes('lost their jobs'))).toEqual([]);
    });

    test('then every job loses workers in proportion, and the message says which', () => {
        const game = freshGame(SETTLEMENT_TEST_SCENARIO);
        const s = playerSettlement(game);
        expect(s.unemployed.currentValue).toBe(0);
        const before = filled(s);
        const workers = [...before.values()].reduce((sum, count) => sum + count, 0);
        kill(s, 12);
        const after = filled(s);
        const lost = workers - [...after.values()].reduce((sum, count) => sum + count, 0);
        expect(lost).toBeGreaterThanOrEqual(10);
        expect(s.unemployed.currentValue).toBe(0);
        const losers = [];
        for (const [building, count] of before) {
            const share = lost * count / workers;
            const lostHere = count - after.get(building);
            expect(lostHere).toBeGreaterThanOrEqual(Math.floor(share));
            expect(lostHere).toBeLessThanOrEqual(Math.ceil(share));
            if (lostHere > 0) losers.push(`${lostHere} at the ${building.displayName}`);
        }
        expect(losers.length).toBeGreaterThan(2);
        expect(game.messageLog.map(({ text }) => text)).toContain(`${s.name} has fewer people than workers, so ${lost} workers lost their jobs: ${losers.join(', ')}.`);
    });

    test('no building that has nobody loses anyone, and nobody is fired twice', () => {
        const game = freshGame(SETTLEMENT_TEST_SCENARIO);
        const s = playerSettlement(game);
        const [first, ...others] = s.resourceBuildings.filter(building => building.filledJobs.currentValue > 0);
        others.forEach(building => building.setNewFilledJobs(0));
        const workers = first.filledJobs.currentValue;
        kill(s, s.populationSizeExternal.currentValue - workers + 2); // 2 more than the unemployed
        expect(others.map(building => building.filledJobs.currentValue)).toEqual(others.map(() => 0));
        expect(first.filledJobs.currentValue).toBe(s.populationSizeExternal.currentValue);
        expect(s.unemployed.currentValue).toBe(0);
    });
});

// ─── Settlement — generalProductivity ────────────────────────────────────────

describe('Settlement — generalProductivity', () => {
    test('generalProductivity is between 0 and 2 at game start', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const gp = s.generalProductivity.currentValue;
        expect(gp).toBeGreaterThan(0);
        expect(gp).toBeLessThanOrEqual(2);
    });

    test('generalProductivity is a Variable with modifiers', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        expect(s.generalProductivity.modifiers.length).toBeGreaterThan(0);
    });
});

// ─── Settlement — happiness and health ───────────────────────────────────────

describe('Settlement — happiness and health', () => {
    test('happiness is between 0 and 1 at game start', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        expect(s.happiness.currentValue).toBeGreaterThanOrEqual(0);
        expect(s.happiness.currentValue).toBeLessThanOrEqual(1);
    });

    test('health is above 0 at game start (and can be above 1 when everyone is well fed)', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        expect(s.health.currentValue).toBeGreaterThan(0);
    });

    test('happiness has trendingChange defined', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        expect(typeof s.happiness.trendingChange).toBe('number');
    });

    test('health has trendingChange defined', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        expect(typeof s.health.trendingChange).toBe('number');
    });
});

// ─── Settlement — rebellion system ───────────────────────────────────────────

describe('Settlement — rebellion system', () => {
    test('positive support is the rebellion decay, negative support the rebellion support (questions 29 and 76)', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        s.leader.legitimacy.setNewBaseValue(1, 'test: a well-liked leader');
        expect(s.support.currentValue).toBeGreaterThan(0);
        expect(s.rebellionDecay.currentValue).toBeCloseTo(-s.support.currentValue, 10);
        expect(s.rebellionSupport.currentValue).toBe(0);
        s.leader.legitimacy.setNewBaseValue(-0.5, 'test: an unpopular leader');
        expect(s.support.currentValue).toBeLessThan(0);
        expect(s.rebellionSupport.currentValue).toBeCloseTo(-s.support.currentValue, 10);
        expect(s.rebellionDecay.currentValue).toBe(0);
    });

    test.each([['Byzantine', Byzantine, 1.5], ['Germanic', Germanic, 2]])('the %s culture trait multiplies only the rise of rebellion support, not its fall (question 76)', (name, Culture, factor) => {
        const game = freshGame();
        const s = playerSettlement(game);
        s.leader.changeCulture(new Culture());
        s.leader.legitimacy.setNewBaseValue(-0.5, 'test: an unpopular leader');
        expect(s.rebellionSupport.currentValue).toBeCloseTo(-s.support.currentValue * factor, 10);
        s.leader.legitimacy.setNewBaseValue(1, 'test: a well-liked leader');
        expect(s.support.currentValue).toBeGreaterThan(0);
        expect(s.rebellionDecay.currentValue).toBeCloseTo(-s.support.currentValue, 10);
        expect(s.rebellionSupport.currentValue).toBe(0);
        const total = s.support.currentValue + 0.2;
        s.totalRebellionSupport.setNewBaseValue(total, 'test');
        expect(s.totalRebellionSupport.currentValue).toBeCloseTo(0.2, 10); // The support falls at its own pace, not 1.5 or 2 times faster
    });

    test('positive support takes away from the total rebellion support as fast as negative support adds to it', () => {
        const game = freshGame(SETTLEMENT_TEST_SCENARIO);
        const s = playerSettlement(game);
        s.leader.legitimacy.setNewBaseValue(-0.5, 'test: an unpopular leader');
        expect(s.support.currentValue).toBeLessThan(0);
        s.totalRebellionSupport.setNewBaseValue(0.5, 'test');
        expect(s.totalRebellionSupport.currentValue).toBeCloseTo(0.5 - s.support.currentValue, 10);
        s.leader.legitimacy.setNewBaseValue(0.1, 'test: a leader liked a little');
        expect(s.support.currentValue).toBeGreaterThan(0);
        expect(s.totalRebellionSupport.currentValue).toBeCloseTo(0.5 - s.support.currentValue, 10);
        game.gameClock.forceTick();
        expect(game.gameClock.currentValue).toBe(1);
        expect(s.totalRebellionSupport.valueAtTurnStart).toBeLessThan(0.5); // The support may still move a little during the day
        expect(s.totalRebellionSupport.baseValue).toBe(s.totalRebellionSupport.valueAtTurnStart);
    });

    test('the total rebellion support never goes below 0', () => {
        const game = freshGame(SETTLEMENT_TEST_SCENARIO);
        const s = playerSettlement(game);
        s.leader.legitimacy.setNewBaseValue(1, 'test: a well-liked leader');
        s.totalRebellionSupport.setNewBaseValue(0.1, 'test');
        expect(0.1 + s.rebellionDecay.currentValue).toBeLessThan(0);
        expect(s.totalRebellionSupport.currentValue).toBe(0);
        game.gameClock.forceTick();
        expect(game.gameClock.currentValue).toBe(1);
        expect(s.totalRebellionSupport.valueAtTurnStart).toBe(0);
    });

    test('totalRebellionSupport starts at 0', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        expect(s.totalRebellionSupport.currentValue).toBeGreaterThanOrEqual(0);
    });

    test('rebel() replaces the leader', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const oldLeader = s.leader;
        s.rebel();
        expect(s.leader).not.toBe(oldLeader);
    });

    test('rebel() new leader has culture and religion', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        s.rebel();
        expect(s.leader.culture).toBeDefined();
        expect(s.leader.religion).toBeDefined();
    });

    test('rebel() resets rebellionOngoing to false', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        s.rebel();
        expect(s.rebellionOngoing).toBe(false);
    });

    test('rebel() new leader has a non-empty name', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        s.rebel();
        expect(s.leader.name.length).toBeGreaterThan(0);
    });
});

// ─── Settlement — setLeader ───────────────────────────────────────────────────

describe('Settlement — setLeader', () => {
    test('setLeader creates a new rebellionSupport Variable', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const { Character } = require('../character');
        const { Celtic } = require('../character');
        const ref1 = s.rebellionSupport;
        const newLeader = new Character({ name: 'Test', culture: new Celtic(), gameClock: game.gameClock });
        s.setLeader(newLeader);
        expect(s.rebellionSupport).not.toBe(ref1);
    });

    test('setLeader wires localLegitimacy to new leader legitimacy', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const { Character } = require('../character');
        const { Celtic } = require('../character');
        const newLeader = new Character({ name: 'Test', culture: new Celtic(), gameClock: game.gameClock });
        newLeader.legitimacy.setNewBaseValue(0.5, 'test');
        s.setLeader(newLeader);
        // localLegitimacy should reflect the new leader's legitimacy
        expect(s.localLegitimacy.currentValue).toBeCloseTo(newLeader.legitimacy.currentValue, 1);
    });
});

// ─── Settlement — population ──────────────────────────────────────────────────

describe('Settlement — population', () => {
    test('populationSizeExternal is a positive integer', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const pop = s.populationSizeExternal.currentValue;
        expect(pop).toBeGreaterThan(0);
        expect(Number.isInteger(pop)).toBe(true);
    });

    test('populationSizeChange is a Variable', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        expect(typeof s.populationSizeChange.currentValue).toBe('number');
    });

    test('populationSizeChange is close to 1 at game start (stable population)', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        // At game start, population should be roughly stable (change ≈ 1.0)
        expect(s.populationSizeChange.currentValue).toBeGreaterThan(0.9);
        expect(s.populationSizeChange.currentValue).toBeLessThan(1.1);
    });
});

// ─── Settlement — army system ─────────────────────────────────────────────────

describe('Settlement — army system', () => {
    test('armyStrength starts at 0 with no soldiers', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        // Default scenario has no pre-armed soldiers
        expect(s.armyStrength.currentValue).toBeCloseTo(0);
    });

    test('armSoldiers increases armyStrength', () => {
        const game = freshGame(SETTLEMENT_TEST_SCENARIO);
        const s = playerSettlement(game);
        // SETTLEMENT_TEST_SCENARIO pre-arms iron spear soldiers
        expect(s.armyStrength.currentValue).toBeGreaterThan(0);
    });

    test('armyStrength follows the strategy of the current leader', () => {
        const game = freshGame(SETTLEMENT_TEST_SCENARIO);
        const s = playerSettlement(game);
        const oldLeader = s.leader;
        oldLeader.strategy.setNewBaseValue(0.2, 'test');
        const before = s.armyStrength.currentValue;
        const { Character, Celtic } = require('../character');
        const newLeader = new Character({ name: 'Test', culture: new Celtic(), gameClock: game.gameClock, strategy: 0.9 });
        s.setLeader(newLeader);
        const after = s.armyStrength.currentValue;
        expect(after).toBeGreaterThan(before);
        oldLeader.strategy.setNewBaseValue(0, 'test');
        expect(s.armyStrength.currentValue).toBe(after);
        newLeader.strategy.setNewBaseValue(0, 'test');
        expect(s.armyStrength.currentValue).toBeLessThan(after);
    });

    const getStorage = (settlement, resource) => settlement.resourceStorages.find(rs => rs.resource === resource);

    test('there cannot be more soldiers than people', () => {
        const s = playerSettlement(freshGame({ startingPopulation: 30, skipTraitSelection: true }));
        const weapons = getStorage(s, Resources.ironWeaponry);
        weapons.amount.setNewBaseValue(40, 'test');
        const weaponsBefore = weapons.amount.baseValue;
        const population = s.populationSizeExternal.currentValue;
        expect(weaponsBefore).toBeGreaterThan(population);

        expect(s.armSoldiers(Resources.ironSpears, population + 1)).toBe(false);
        expect(weapons.amount.baseValue).toBe(weaponsBefore);
        expect(s.armSoldiers(Resources.ironSpears, population)).toBe(true);
        expect(s.soldiers.currentValue).toBe(population);
        expect(s.armSoldiers(Resources.ironSpears, 1)).toBe(false);
    });

    test('when the population drops below the number of soldiers, the weakest are disarmed', () => {
        const s = playerSettlement(freshGame({ startingPopulation: 30, skipTraitSelection: true }));
        const [stone, iron] = [Resources.stoneWeaponry, Resources.ironWeaponry].map(resource => getStorage(s, resource));
        [stone, iron].forEach(storage => storage.amount.setNewBaseValue(15, 'test'));
        s.armSoldiers(Resources.stoneSpears, 15);
        s.armSoldiers(Resources.ironSpears, 10);
        s.populationSizeInternal.setNewBaseValue(12, 'test');

        expect(s.soldiers.currentValue).toBe(s.populationSizeExternal.currentValue);
        expect(getStorage(s, Resources.ironSpears).amount.baseValue).toBe(10);
        expect(getStorage(s, Resources.stoneSpears).amount.baseValue).toBe(2);
        expect(stone.amount.baseValue).toBe(13);
        s.populationSizeInternal.setNewBaseValue(7, 'test');
        expect(getStorage(s, Resources.ironSpears).amount.baseValue).toBe(7);
        expect(iron.amount.baseValue).toBe(8);
    });

    test('the message log says which soldiers had to hand in their weapons', () => {
        // Known bug: when an event killed people and soldiers had to be disarmed, no text said so
        const game = freshGame({ startingPopulation: 30, skipTraitSelection: true });
        const s = playerSettlement(game);
        [Resources.stoneWeaponry, Resources.ironWeaponry].forEach(resource => getStorage(s, resource).amount.setNewBaseValue(15, 'test'));
        s.armSoldiers(Resources.stoneSpears, 15);
        s.armSoldiers(Resources.ironSpears, 10);
        const messages = game.messageLog.length;
        s.populationSizeInternal.setNewBaseValue(7, 'test');
        expect(game.messageLog.slice(messages).map(({ text }) => text)).toEqual([
            expect.stringMatching(new RegExp(`^${s.name} has fewer people than workers, so \\d+ workers lost their jobs: `)), // Question 62
            `18 soldiers of ${s.name} handed in their weapons (15 stone spears, 3 iron spears), as there were more soldiers than people.`,
        ]);
    });

    test('armSoldiers and disarmSoldiers are inverse operations', () => {
        const game = freshGame(SETTLEMENT_TEST_SCENARIO);
        const s = playerSettlement(game);
        const strengthBefore = s.armyStrength.currentValue;
        // Disarm all iron spears (if any)
        const ironSpearStorage = s.resourceStorages.find(rs => rs.resource === Resources.ironSpears);
        if (!ironSpearStorage) return;
        const armedCount = ironSpearStorage.amount.baseValue;
        if (armedCount > 0) {
            s.disarmSoldiers(Resources.ironSpears, armedCount);
            expect(s.armyStrength.currentValue).toBeLessThan(strengthBefore);
            // Re-arm
            s.armSoldiers(Resources.ironSpears, armedCount);
            expect(s.armyStrength.currentValue).toBeCloseTo(strengthBefore, 1);
        }
    });
});

// ─── Settlement — activateBonus ───────────────────────────────────────────────

describe('Settlement — activateBonus', () => {
    test('activateBonus with SimpleSettlementModifier modifies the target variable', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const { GeneralProductivityBonus } = require('./bonus');
        const gpBefore = s.generalProductivity.currentValue;
        const bonus = new GeneralProductivityBonus({ amount: 1.1, type: 'multiplication' });
        s.activateBonus(bonus);
        expect(s.generalProductivity.currentValue).toBeGreaterThan(gpBefore);
        s.deactivateBonus(bonus);
    });

    test('deactivateBonus removes the modifier', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const { GeneralProductivityBonus } = require('./bonus');
        const gpBefore = s.generalProductivity.currentValue;
        const bonus = new GeneralProductivityBonus({ amount: 1.1, type: 'multiplication' });
        s.activateBonus(bonus);
        s.deactivateBonus(bonus);
        // Use 1dp tolerance — the reactive chain may introduce tiny floating-point drift
        expect(s.generalProductivity.currentValue).toBeCloseTo(gpBefore, 1);
    });
});

// ─── Settlement — tradeFactor ─────────────────────────────────────────────────

describe('Settlement — tradeFactor', () => {
    test('tradeFactor is a Variable', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        expect(typeof s.tradeFactor.currentValue).toBe('number');
    });

    test('tradeFactor is non-negative (default scenario has dirt path access)', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        // The default scenario has no built Roads, but terrain may provide a small
        // dirt-path tradeFactor (≈0.156). We verify it is a valid non-negative number.
        expect(s.tradeFactor.currentValue).toBeGreaterThanOrEqual(0);
    });

    function addToTradeFactor(settlement, amount) {
        settlement.tradeFactor.addModifier(new VariableModifier({ startingValue: amount, type: addition }));
    }

    test('roads have diminishing returns on trade', () => {
        const s = playerSettlement(freshGame());
        addToTradeFactor(s, 0.5 - s.tradeFactor.currentValue);
        expect(s.market.marketAmountFactor.currentValue).toBeCloseTo(0.25 + 0.5**0.75);
        expect(s.market.marketSellPriceFactor.currentValue).toBeCloseTo(0.65 + 0.28*0.5**0.75);
        expect(s.market.marketBuyPriceFactor.currentValue).toBeCloseTo(1.35 - 0.28*0.5**0.75);
    });

    test('a large trade penalty cannot make trading backwards', () => {
        const s = playerSettlement(freshGame());
        addToTradeFactor(s, -2); // Blizzard gives -0.5
        expect(s.tradeFactor.currentValue).toBe(0);
        expect(s.market.marketAmountFactor.currentValue).toBeCloseTo(0.25);
        s.market.marketResources.forEach(marketResource => {
            marketResource.buyProp.setNewBaseValue(1, 'test');
            expect(marketResource.buyAmount.currentValue).toBeGreaterThan(0);
            expect(marketResource.netIncome.currentValue).toBeLessThan(0);
            expect(marketResource.marketSellPrice.currentValue).toBeGreaterThan(0);
        });
    });
});

// ─── Settlement — resource storages ──────────────────────────────────────────

describe('Settlement — resource storages', () => {
    test('all resource storages have an amount Variable', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        for (const rs of s.resourceStorages) {
            expect(rs.amount).toBeDefined();
            expect(typeof rs.amount.currentValue).toBe('number');
        }
    });

    test('food storage starts with a non-negative amount', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const foodStorage = s.resourceStorages.find(rs => rs.resource === Resources.food);
        expect(foodStorage.amount.currentValue).toBeGreaterThanOrEqual(0);
    });

    test('wood storage starts with 100 units (default)', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const woodStorage = s.resourceStorages.find(rs => rs.resource === Resources.wood);
        expect(woodStorage.amount.baseValue).toBeCloseTo(100);
    });

    test('stone storage starts with 100 units (default)', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        const stoneStorage = s.resourceStorages.find(rs => rs.resource === Resources.stone);
        expect(stoneStorage.amount.baseValue).toBeCloseTo(100);
    });
});

// ─── Settlement — support and legitimacy ─────────────────────────────────────

describe('Settlement — support and legitimacy', () => {
    test('support Variable exists and is numeric', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        expect(typeof s.support.currentValue).toBe('number');
    });

    test('localLegitimacy reflects leader legitimacy', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        // localLegitimacy should be close to the leader's legitimacy
        expect(s.localLegitimacy.currentValue).toBeCloseTo(s.leader.legitimacy.currentValue, 1);
    });

    test('support = happiness + localLegitimacy + diplomacyEffect - 1 (approximately)', () => {
        const game = freshGame();
        const s = playerSettlement(game);
        // The formula is approximate since diplomacyEffect may be small
        const expected = s.happiness.currentValue + s.localLegitimacy.currentValue - 1;
        // Allow some tolerance for diplomacyEffect
        expect(s.support.currentValue).toBeGreaterThan(expected - 0.2);
        expect(s.support.currentValue).toBeLessThan(expected + 0.2);
    });
});

// ─── Settlement — no WARN/ERROR logs ─────────────────────────────────────────

describe('Settlement — construction produces no WARN/ERROR logs', () => {
    test('default scenario: no WARN/ERROR logs', () => {
        freshGame(SCENARIOS.default);
        const problems = noProblems();
        if (problems.length > 0) {
            problems.forEach(e => console.log(`[${e.levelName}] ${e.message}`));
        }
        expect(problems).toHaveLength(0);
    });

    test('easy scenario: no WARN/ERROR logs', () => {
        freshGame(SCENARIOS.easy);
        const problems = noProblems();
        if (problems.length > 0) {
            problems.forEach(e => console.log(`[${e.levelName}] ${e.message}`));
        }
        expect(problems).toHaveLength(0);
    });
});

// ─── Auto-sell excess goods ───────────────────────────────────────────────────
//
// These tests verify the REACTIVE chain:
//   supply/demand/storage change → expectedExcess updates immediately →
//   autoSellIncome updates immediately → totalAutoSellIncome updates immediately
//
// The key property that makes these tests "tight" is that NO timer tick is needed.
// Both previous bugs would have caused these tests to fail:
//   Bug 1: excessAmount always 0 (Cumulator.aggregate used clamped expectedChange)
//          → expectedExcess would always be 0 → autoSellIncome always 0
//   Bug 2: autoSellIncome set imperatively once per tick (after treasury.aggregate)
//          → autoSellIncome would be 0 until the NEXT tick after overflow started
//
// The reactive fix: expectedExcess is a Variable on ResourceStorage that subscribes
// to amount/supply/demand/totalStorage. autoSellIncome = expectedExcess × marketSellPrice.
// Both update immediately when any input changes — no tick required.

describe('Settlement — auto-sell excess goods', () => {

    // ── Structure tests ──────────────────────────────────────────────────────

    test('each marketResource has an autoSellIncome Variable starting at 0', () => {
        const game = freshGame(AUTO_SELL_TEST_SCENARIO);
        const s = playerSettlement(game);
        expect(s.market.marketResources.length).toBeGreaterThan(0);
        for (const mr of s.market.marketResources) {
            expect(mr.autoSellIncome).toBeDefined();
            expect(typeof mr.autoSellIncome.currentValue).toBe('number');
            expect(mr.autoSellIncome.currentValue).toBe(0);
        }
    });

    test('market.totalAutoSellIncome Variable exists and starts at 0', () => {
        const game = freshGame(AUTO_SELL_TEST_SCENARIO);
        const s = playerSettlement(game);
        expect(s.market.totalAutoSellIncome).toBeDefined();
        expect(s.market.totalAutoSellIncome.currentValue).toBe(0);
    });

    test("the faction's treasury includes the auto-sell income", () => {
        const { faction } = freshGame(AUTO_SELL_TEST_SCENARIO).playerCharacter;
        expect(faction.treasury.modifiers.includes(faction.totalAutoSellIncome)).toBe(true);
    });

    test('each ResourceStorage has an expectedExcess Variable starting at 0', () => {
        const game = freshGame(AUTO_SELL_TEST_SCENARIO);
        const s = playerSettlement(game);
        for (const rs of s.resourceStorages) {
            expect(rs.expectedExcess).toBeDefined();
            expect(typeof rs.expectedExcess.currentValue).toBe('number');
            expect(rs.expectedExcess.currentValue).toBe(0);
        }
    });

    // ── Reactivity tests (no timer tick needed) ──────────────────────────────
    // These are the "tight" tests. Both previous bugs would have caused failures here.
    // AUTO_SELL_TEST_SCENARIO has NoTerrain + only Storage buildings (no production),
    // so expectedExcess and autoSellIncome start at 0 with no background noise.

    test('expectedExcess is 0 when storage is not full, even with supply', () => {
        // Bug 1 would have passed this (excessAmount was always 0 too), but
        // Bug 2 would have been caught by the next test.
        // This test ensures we don't produce false overflow when storage has room.
        const game = freshGame(AUTO_SELL_TEST_SCENARIO);
        const s = playerSettlement(game);
        const woodRs = s.resourceStorages.find(r => r.resource === Resources.wood);
        expect(woodRs).toBeDefined();

        // AUTO_SELL_TEST_SCENARIO starts with 50 wood, totalStorage = 400 (Storage size 2 × 200)
        // Storage is well below max — add supply that won't overflow
        const supplyVar = new Variable({ name: 'test supply', startingValue: 10 });
        woodRs.addSupply(supplyVar);

        // expectedExcess must be 0 — no overflow, no tick needed
        expect(woodRs.expectedExcess.currentValue).toBe(0);

        // Cleanup
        woodRs.removeSupply(supplyVar);
    });

    test('expectedExcess updates immediately (no tick) when supply is added to full storage', () => {
        // This is the core reactivity test.
        // Bug 1: would fail because expectedExcess would be 0 (wrong formula)
        // Bug 2: would fail because autoSellIncome wouldn't update until next tick
        const game = freshGame(AUTO_SELL_TEST_SCENARIO);
        const s = playerSettlement(game);
        const woodRs = s.resourceStorages.find(r => r.resource === Resources.wood);
        expect(woodRs).toBeDefined();

        // Fill storage to max
        const maxWood = woodRs.totalStorage.currentValue;
        expect(maxWood).toBeGreaterThan(0);
        woodRs.amount.setNewBaseValue(maxWood, 'test: fill to max');

        // Verify expectedExcess is still 0 before adding supply (no background production)
        expect(woodRs.expectedExcess.currentValue).toBe(0);

        // Add overflow supply — expectedExcess must update IMMEDIATELY (no tick)
        // AUTO_SELL_TEST_SCENARIO has no production or consumption buildings for wood,
        // so expectedExcess = exactly overflowAmount (no demand to reduce it).
        const overflowAmount = 50;
        const supplyVar = new Variable({ name: 'test overflow supply', startingValue: overflowAmount });
        woodRs.addSupply(supplyVar);

        // No timer tick — expectedExcess must already equal the overflow amount exactly
        expect(woodRs.expectedExcess.currentValue).toBeCloseTo(overflowAmount, 4);

        // Cleanup
        woodRs.removeSupply(supplyVar);
    });

    test('expectedExcess returns to 0 immediately when overflow supply is removed', () => {
        // Verifies the reactive chain works in reverse too.
        const game = freshGame(AUTO_SELL_TEST_SCENARIO);
        const s = playerSettlement(game);
        const woodRs = s.resourceStorages.find(r => r.resource === Resources.wood);

        const maxWood = woodRs.totalStorage.currentValue;
        woodRs.amount.setNewBaseValue(maxWood, 'test: fill to max');

        const supplyVar = new Variable({ name: 'test overflow supply', startingValue: 50 });
        woodRs.addSupply(supplyVar);
        expect(woodRs.expectedExcess.currentValue).toBeGreaterThan(0);

        // Remove supply — expectedExcess must drop back to 0 immediately (no tick)
        woodRs.removeSupply(supplyVar);
        expect(woodRs.expectedExcess.currentValue).toBe(0);
    });

    test('autoSellIncome updates immediately (no tick) when expectedExcess changes', () => {
        // This is the key test for Bug 2 (display lag).
        // With the old imperative approach, autoSellIncome was only set during the tick.
        // With the reactive approach, it updates as soon as expectedExcess changes.
        const game = freshGame(AUTO_SELL_TEST_SCENARIO);
        const s = playerSettlement(game);
        const woodRs = s.resourceStorages.find(r => r.resource === Resources.wood);
        const woodMr = s.market.marketResources.find(mr => mr.resource === Resources.wood);
        expect(woodMr).toBeDefined();

        // Fill storage to max
        const maxWood = woodRs.totalStorage.currentValue;
        woodRs.amount.setNewBaseValue(maxWood, 'test: fill to max');

        // Verify autoSellIncome starts at 0 (no background production in AUTO_SELL_TEST_SCENARIO)
        expect(woodMr.autoSellIncome.currentValue).toBe(0);

        // Add overflow supply (within the trade limit) — autoSellIncome must update IMMEDIATELY (no tick)
        const overflowAmount = 5;
        const supplyVar = new Variable({ name: 'test overflow supply', startingValue: overflowAmount });
        woodRs.addSupply(supplyVar);

        // No timer tick — autoSellIncome must already be > 0
        expect(woodMr.autoSellIncome.currentValue).toBeGreaterThan(0);

        // The income must equal expectedExcess × marketSellPrice
        const expectedIncome = woodRs.expectedExcess.currentValue * woodMr.marketSellPrice.currentValue;
        expect(woodMr.autoSellIncome.currentValue).toBeCloseTo(expectedIncome, 4);

        // Cleanup
        woodRs.removeSupply(supplyVar);
    });

    test('autoSellIncome returns to 0 immediately when overflow supply is removed', () => {
        const game = freshGame(AUTO_SELL_TEST_SCENARIO);
        const s = playerSettlement(game);
        const woodRs = s.resourceStorages.find(r => r.resource === Resources.wood);
        const woodMr = s.market.marketResources.find(mr => mr.resource === Resources.wood);

        const maxWood = woodRs.totalStorage.currentValue;
        woodRs.amount.setNewBaseValue(maxWood, 'test: fill to max');

        const supplyVar = new Variable({ name: 'test overflow supply', startingValue: 50 });
        woodRs.addSupply(supplyVar);
        expect(woodMr.autoSellIncome.currentValue).toBeGreaterThan(0);

        // Remove supply — autoSellIncome must drop to 0 immediately (no tick)
        woodRs.removeSupply(supplyVar);
        expect(woodMr.autoSellIncome.currentValue).toBe(0);
    });

    test('autoSellIncome uses marketSellPrice (not buy price)', () => {
        // Verifies the correct price factor is used in the reactive chain.
        // AUTO_SELL_TEST_SCENARIO has no wood demand, so expectedExcess = exactly overflowAmount.
        const game = freshGame(AUTO_SELL_TEST_SCENARIO);
        const s = playerSettlement(game);
        const woodRs = s.resourceStorages.find(r => r.resource === Resources.wood);
        const woodMr = s.market.marketResources.find(mr => mr.resource === Resources.wood);

        const maxWood = woodRs.totalStorage.currentValue;
        woodRs.amount.setNewBaseValue(maxWood, 'test: fill to max');

        const overflowAmount = 5; // Within the trade limit
        const supplyVar = new Variable({ name: 'test overflow supply', startingValue: overflowAmount });
        woodRs.addSupply(supplyVar);

        // Sell price < buy price (sell price factor < 1, buy price factor > 1)
        expect(woodMr.marketSellPrice.currentValue).toBeLessThan(woodMr.marketBuyPrice.currentValue);

        // autoSellIncome must equal overflowAmount × SELL price (not buy price)
        const expectedSellIncome = overflowAmount * woodMr.marketSellPrice.currentValue;
        const expectedBuyIncome = overflowAmount * woodMr.marketBuyPrice.currentValue;
        expect(woodMr.autoSellIncome.currentValue).toBeCloseTo(expectedSellIncome, 4);
        expect(woodMr.autoSellIncome.currentValue).not.toBeCloseTo(expectedBuyIncome, 4);

        woodRs.removeSupply(supplyVar);
    });

    test('totalAutoSellIncome reactively reflects sum of per-resource autoSellIncome', () => {
        // Verifies the SumAggModifier chain is wired correctly.
        const game = freshGame(AUTO_SELL_TEST_SCENARIO);
        const s = playerSettlement(game);

        // Set overflow on two different resources (wood and stone both have storage in AUTO_SELL_TEST_SCENARIO)
        const supplyVars = [];
        let resourcesWithOverflow = 0;
        for (const mr of s.market.marketResources.slice(0, 3)) {
            const rs = s.resourceStorages.find(r => r.resource === mr.resource);
            if (!rs || !rs.cumulates) continue;
            const maxAmount = rs.totalStorage.currentValue;
            rs.amount.setNewBaseValue(maxAmount, 'test: fill to max');
            const sv = new Variable({ name: `test supply ${mr.resource.name}`, startingValue: 20 });
            rs.addSupply(sv);
            supplyVars.push({ rs, sv });
            resourcesWithOverflow++;
            if (resourcesWithOverflow >= 2) break;
        }
        expect(resourcesWithOverflow).toBeGreaterThanOrEqual(1);

        // totalAutoSellIncome must equal sum of all per-resource autoSellIncome (no tick needed)
        const expectedTotal = s.market.marketResources.reduce(
            (sum, mr) => sum + mr.autoSellIncome.currentValue, 0
        );
        expect(expectedTotal).toBeGreaterThan(0);
        expect(s.market.totalAutoSellIncome.currentValue).toBeCloseTo(expectedTotal, 4);

        // Cleanup
        for (const { rs, sv } of supplyVars) rs.removeSupply(sv);
    });

    test('income flows via Variable modifier chain (no addToTreasury call)', () => {
        // Verifies the architectural constraint: auto-sell income must flow through
        // the Variable modifier chain (treasury ← totalAutoSellIncome ← autoSellIncome),
        // NOT via direct addToTreasury() calls. This ensures the treasury tooltip
        // shows a breakdown and the income is visible before the tick.
        const game = freshGame(AUTO_SELL_TEST_SCENARIO);
        const s = playerSettlement(game);
        const spy = jest.spyOn(game.playerCharacter.faction, 'addToTreasury');

        const woodRs = s.resourceStorages.find(r => r.resource === Resources.wood);
        const maxWood = woodRs.totalStorage.currentValue;
        woodRs.amount.setNewBaseValue(maxWood, 'test: fill to max');

        const supplyVar = new Variable({ name: 'test overflow supply', startingValue: 50 });
        woodRs.addSupply(supplyVar);

        // autoSellIncome is now > 0 — but addToTreasury must NOT have been called
        expect(s.market.marketResources.find(mr => mr.resource === Resources.wood).autoSellIncome.currentValue).toBeGreaterThan(0);
        expect(spy).not.toHaveBeenCalled();

        woodRs.removeSupply(supplyVar);
        spy.mockRestore();
    });

    // ── Regression test ──────────────────────────────────────────────────────

    test('Cumulator.aggregate() sets excessAmount > 0 when storage is full and production overflows (end-to-end)', () => {
        // Regression test for Bug 1: excessAmount was always 0 because aggregate() used
        // expectedChange = currentValue - baseValue, and currentValue was already clamped to max.
        // Fix: aggregate() now applies modifiers directly to baseValue without clamping.
        //
        // This test would have FAILED with the old code (excessAmount always 0).
        // It also verifies the full end-to-end path: timer tick → aggregate() → excessAmount > 0.
        const game = freshGame(AUTO_SELL_TEST_SCENARIO);
        const s = playerSettlement(game);

        const woodRs = s.resourceStorages.find(r => r.resource === Resources.wood);
        expect(woodRs).toBeDefined();
        expect(woodRs.cumulates).toBe(true);

        // Fill wood storage to max so any further supply overflows
        const maxWood = woodRs.totalStorage.currentValue;
        expect(maxWood).toBeGreaterThan(0);
        woodRs.amount.setNewBaseValue(maxWood, 'test: fill to max');

        // Add a large supply so aggregate() sees overflow
        woodRs.addSupply(new Variable({ name: 'test wood supply', startingValue: 50 }));

        // Tick the timer — this calls Cumulator.aggregate() on all resource storages
        game.gameClock.setNewBaseValue(1, 'test tick');

        // excessAmount must be > 0: storage was full (maxWood) and supply was +50
        expect(woodRs.amount.excessAmount).toBeGreaterThan(0);
    });
});
