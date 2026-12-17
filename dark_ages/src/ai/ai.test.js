/**
 * ai.test.js
 *
 * The allocations are stored as a snapshot. They also change when the rules of the game change, so after a
 * deliberate change of the rules or the AI, look at the difference and then update it. From dark_ages/:
 *
 *   CI=true npx react-scripts test --watchAll=false --maxWorkers=2 --testPathPattern src/ai -u
 */

import { arrayToParams, DEFAULT_AI_PARAMS, getAIParams, HAND_SET_AI_PARAMS, paramsToArray } from './aiParams.js';
import { runGA } from './geneticAlgorithm.js';
import { evaluateScenario, fromHealthyStart, HeadlessRunner } from './headlessRunner.js';
import { moveWorkers, planJobs, rateJobs, scoreResource } from './jobAllocator.js';
import { getJobs, setJobs } from './localSearch.js';
import { seededRandom } from './random.js';
import { REWARD_FUNCTIONS } from './rewardFunctions.js';
import {
    getBuildingsLockedByResearch, HELD_OUT_SCENARIOS, QUICK_TRAINING_SCENARIOS, TRAINING_SCENARIOS,
} from './trainingScenarios.js';
import { Apothecary, Brewery, CharcoalKiln, Farm, IronMine, LumberjacksHut, Stonecutters } from '../game_logic/settlement/building.js';
import { UnlockBuildingUpgradeBonus } from '../game_logic/settlement/bonus.js';
import { Research } from '../game_logic/settlement/research.js';
import { Resources } from '../game_logic/settlement/resource.js';

// jsdom doesn't have these, and variable.js uses them
global.URL.createObjectURL = () => 'blob:mock';
global.URL.revokeObjectURL = () => {};

const FOOD = { name: 'food' };
const COAL = { name: 'coal' };
const WOOD = { name: 'wood' };
const PARAMS = {
    idealProductionPerCapita: { ...DEFAULT_AI_PARAMS.idealProductionPerCapita, food: 1, coal: 1, wood: 0.001 },
    resourceImportance: { ...DEFAULT_AI_PARAMS.resourceImportance, food: 1, coal: 1, wood: 0.01 },
};

/** A settlement with only what the allocator uses. A worker makes 1 food or 1 wood, or 2 coal from 1 wood. */
function createSimpleSettlement({ population = 12, efficiency = 1, stock = {}, jobs = { farm: 20, kiln: 20, lumberjack: 20 } }) {
    const variable = value => ({ currentValue: value, baseValue: value });
    const createBuilding = (name, output, productionRatio, inputResources = []) => ({
        name,
        outputResource: Object.assign(output, { productionRatio }),
        inputResources,
        productivity: variable(1),
        efficiency: variable(efficiency),
        totalJobs: variable(jobs[name]),
        filledJobs: variable(0),
        setNewFilledJobs(workers) { this.filledJobs = variable(workers); },
    });
    return {
        populationSizeExternal: variable(population),
        popDemands: { food: { resource: FOOD, idealAmount: variable(1) }, coal: { resource: COAL, idealAmount: variable(1) } },
        resourceBuildings: [
            createBuilding('farm', FOOD, 1),
            createBuilding('kiln', COAL, 2, [{ resource: WOOD, multiplier: 0.5 }]),
            createBuilding('lumberjack', WOOD, 1),
        ],
        resourceStorages: [FOOD, COAL, WOOD].map(resource => ({
            resource, outsideSupplies: [], getStock: () => stock[resource.name] ?? 0,
        })),
    };
}

describe('planJobs', () => {
    test('sends just enough people to cut wood for the kiln', () => {
        expect(planJobs(createSimpleSettlement({}), PARAMS)).toEqual([6, 3, 3]);
    });

    test('a more efficient kiln needs fewer lumberjacks', () => {
        expect(planJobs(createSimpleSettlement({ population: 28, efficiency: 2 }), PARAMS)).toEqual([16, 8, 4]);
    });

    test('wood in stock is used up over a year before anyone cuts more', () => {
        expect(planJobs(createSimpleSettlement({ stock: { wood: 1000 } }), PARAMS)).toEqual([8, 4, 0]);
    });

    test('food in stock counts as production, spread over a year', () => {
        const [farm] = planJobs(createSimpleSettlement({ stock: { food: 72 } }), PARAMS); // 6 a day
        expect(farm).toBeLessThan(6);
    });

    test('nobody makes coal if nobody can make wood', () => {
        const settlement = createSimpleSettlement({ jobs: { farm: 20, kiln: 20, lumberjack: 0 } });
        expect(planJobs(settlement, PARAMS)).toEqual([12, 0, 0]);
    });

    test('never plans more workers than jobs or people', () => {
        expect(planJobs(createSimpleSettlement({ population: 30, jobs: { farm: 4, kiln: 3, lumberjack: 5 } }), PARAMS)).toEqual([4, 3, 5]);
        expect(planJobs(createSimpleSettlement({ population: 0 }), PARAMS)).toEqual([0, 0, 0]);
    });
});

describe('rateJobs', () => {
    // 12 people want 12 food, 12 coal and 6 wood (for 6 at the kiln, who need 1 each)
    const params = {
        idealProductionPerCapita: { ...PARAMS.idealProductionPerCapita, wood: 0.5 },
        resourceImportance: { ...PARAMS.resourceImportance, food: 2, wood: 1 },
    };

    test('0 at the ideal, and squared distances from it, weighted by importance', () => {
        const settlement = createSimpleSettlement({});
        expect(rateJobs(settlement, [12, 6, 6], params)).toBeCloseTo(0, 6);
        expect(rateJobs(settlement, [6, 6, 6], params)).toBeCloseTo(2 * 0.5 ** 2 / 2, 6); // Half the food
        expect(rateJobs(settlement, [18, 6, 6], params)).toBeCloseTo(0.5 ** 2 / 2 / 2, 6); // Half too much
        expect(rateJobs(settlement, [12, 6, 0], params)).toBeCloseTo(0.5 + 0.5, 6); // No wood, so no coal either
    });

    test('the plan is at least as good as other allocations', () => {
        const settlement = createSimpleSettlement({});
        const plan = planJobs(settlement, params);
        for (const other of [[4, 4, 4], [8, 2, 2], [6, 4, 2], [5, 4, 3]]) {
            expect(rateJobs(settlement, plan, params)).toBeLessThanOrEqual(rateJobs(settlement, other, params));
        }
    });
});

test('moveWorkers moves at most as many as asked, spread over the buildings, and always hires the unemployed', () => {
    const settlement = createSimpleSettlement({ population: 12 });
    setJobs(settlement, [10, 0, 0]); // 2 unemployed
    expect(moveWorkers(settlement, [4, 4, 4], 2)).toBe(2);
    expect(getJobs(settlement)).toEqual([8, 2, 2]);
    expect(moveWorkers(settlement, [4, 4, 4])).toBe(4);
    expect(getJobs(settlement)).toEqual([4, 4, 4]);
});

describe('parameters per reward', () => {
    test('balanced is the default, and a reward without its own parameters gets the hand-set ones', () => {
        expect(getAIParams()).toBe(DEFAULT_AI_PARAMS);
        expect(getAIParams('balanced')).toBe(DEFAULT_AI_PARAMS);
        expect(getAIParams('happiness')).toBe(HAND_SET_AI_PARAMS);
    });

    test.each(['balanced', 'survivalist', 'expansionist', 'warlord'])('%s has a value for every resource', rewardName => {
        expect(arrayToParams(paramsToArray(getAIParams(rewardName)))).toEqual(getAIParams(rewardName));
    });
});

describe('training scenarios respect research', () => {
    test('what research unlocks comes from the research tree', () => {
        const locked = getBuildingsLockedByResearch([]);
        for (const building of [Brewery, Apothecary, IronMine, Stonecutters]) expect(locked).toContain(building.name);
        for (const building of [Farm, LumberjacksHut, CharcoalKiln]) expect(locked).not.toContain(building.name);
        expect(getBuildingsLockedByResearch([Research.tree.brewing[0].name])).not.toContain(Brewery.name);
    });

    test.each([...TRAINING_SCENARIOS, ...HELD_OUT_SCENARIOS].map(scenario => [scenario.id, scenario]))('%s', (_, scenario) => {
        const locked = getBuildingsLockedByResearch(scenario.preResearched);
        const built = Object.entries(scenario.startingBuildingSizes).filter(([, size]) => size > 0).map(([name]) => name);
        expect(built.filter(name => locked.has(name))).toEqual([]);
        const unlockedUpgrades = scenario.preResearched.flatMap(name => Object.values(Research.tree).flat()
            .find(research => research.name === name).researchBonuses
            .filter(bonus => bonus instanceof UnlockBuildingUpgradeBonus)
            .map(bonus => `${bonus.buildingName}: ${bonus.upgradeName}`));
        const runner = new HeadlessRunner(scenario);
        const upgrades = Object.entries(scenario.startingBuildingUpgrades).map(([name, index]) =>
            `${name}: ${runner.settlement.getBuildingByName(name).upgrades[index].name}`);
        runner.destroy();
        expect(upgrades.filter(upgrade => !unlockedUpgrades.includes(upgrade))).toEqual([]);
    });
});

test('the economic reward counts what is left over, so wood that becomes charcoal only counts as charcoal', () => {
    const runner = new HeadlessRunner(TRAINING_SCENARIOS[0]);
    const { settlement } = runner;
    const storages = settlement.resourceStorages.filter(storage => settlement.idealPrices[storage.resource.name] > 0);
    const valueOf = getAmount => 0.1 * storages.reduce((total, storage) =>
        total + getAmount(storage) * settlement.idealPrices[storage.resource.name], 0) / settlement.populationSizeExternal.currentValue;
    const wood = settlement.resourceStorages.find(storage => storage.resource === Resources.wood);
    const coal = settlement.resourceStorages.find(storage => storage.resource === Resources.coal);
    expect(coal.supply.variable.currentValue).toBeGreaterThan(0);
    expect(wood.demand.variable.currentValue).toBeGreaterThan(0); // Only the kilns use wood
    const everythingMade = valueOf(storage => storage.supply.variable.currentValue);
    const woodUsed = valueOf(storage => storage === wood ? storage.demand.variable.currentValue : 0);
    expect(REWARD_FUNCTIONS.economic(settlement)).toBeCloseTo(everythingMade - woodUsed, 10);
    runner.destroy();
});

describe('in a real game', () => {
    test('allocations on the training scenarios', () => {
        const allocations = Object.fromEntries(TRAINING_SCENARIOS.map(scenario => {
            const { jobs } = evaluateScenario(DEFAULT_AI_PARAMS, scenario);
            return [scenario.id, jobs.filter(job => job.workers > 0).map(job => `${job.name} ${job.workers}`).join(', ')];
        }));
        expect(allocations).toMatchSnapshot();
    });

    test('allocateJobs does what planJobs says, employs everyone, and planning changes nothing', () => {
        for (const scenario of TRAINING_SCENARIOS) {
            const runner = new HeadlessRunner(scenario);
            const { settlement } = runner;
            const readState = () => [...getJobs(settlement), settlement.health.currentValue, settlement.generalProductivity.currentValue];
            const before = readState();
            const plan = planJobs(settlement);
            expect(readState()).toEqual(before);
            runner.allocateJobs(DEFAULT_AI_PARAMS);
            expect(getJobs(settlement)).toEqual(plan);
            expect(settlement.unemployed.currentValue).toBe(0);
            runner.destroy();
        }
    });

    test('the score does not depend on what people did before', () => {
        const runner = new HeadlessRunner(TRAINING_SCENARIOS[6]); // This one can get stuck in starvation
        const { settlement } = runner;
        const jobs = getJobs(settlement);
        const getScore = () => {
            fromHealthyStart(settlement, () => setJobs(settlement, jobs));
            return runner.evaluate();
        };
        const score = getScore();
        setJobs(settlement, jobs.map(() => 0));
        expect(getScore()).toBeCloseTo(score, 6);
        runner.destroy();
    });
});

test('params survive the conversion to an array and back', () => {
    expect(arrayToParams(paramsToArray(DEFAULT_AI_PARAMS))).toEqual(DEFAULT_AI_PARAMS);
});

test('training is reproducible, and never ends up worse than it started', async () => {
    const train = () => runGA({
        generations: 3, populationSize: 4, eliteCount: 0, mutationSigma: 2, // Reckless, so it usually gets worse
        scenariosPerGeneration: 1, scenarios: QUICK_TRAINING_SCENARIOS, random: seededRandom(1),
    });
    const result = await train();
    expect(result.history).toHaveLength(3);
    expect(result.finalPopulation).toHaveLength(4);
    expect(result.bestFitness).toBeGreaterThanOrEqual(result.initialBestFitness);
    expect(await train()).toEqual(result);
});
