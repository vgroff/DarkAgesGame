/**
 * ai.test.js
 *
 * The allocations are stored as a snapshot. They also change when the rules of the game change, so after a
 * deliberate change of the rules or the AI, look at the difference and then update it. From dark_ages/:
 *
 *   CI=true npx react-scripts test --watchAll=false --maxWorkers=2 --testPathPattern src/ai -u
 */

import { arrayToParams, DEFAULT_AI_PARAMS, paramsToArray } from './aiParams.js';
import { runGA } from './geneticAlgorithm.js';
import { evaluateScenario, fromHealthyStart, HeadlessRunner } from './headlessRunner.js';
import { planJobs, scoreResource } from './jobAllocator.js';
import { getJobs, setJobs } from './localSearch.js';
import { seededRandom } from './random.js';
import { QUICK_TRAINING_SCENARIOS, TRAINING_SCENARIOS } from './trainingScenarios.js';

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
        outputResource: Object.assign(output, { productionRatio, cumulates: true }),
        inputResources,
        productivity: variable(1),
        efficiency: variable(efficiency),
        totalJobs: variable(jobs[name]),
        filledJobs: variable(0),
        totalProduction: variable(0),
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
            resource, supply: { variable: variable(0) }, amount: variable(stock[resource.name] ?? 0),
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

test('scoreResource', () => {
    const params = { idealProductionPerCapita: { coal: 0.8 }, resourceImportance: { coal: 2 } }; // With ration 0.5 we want 0.4
    expect(scoreResource('coal', 0, 0.5, params)).toBeCloseTo(2); // Nothing: the importance
    expect(scoreResource('coal', 0.3, 0.5, params)).toBeCloseTo(0.5); // A quarter short, times 2
    expect(scoreResource('coal', 0.4, 0.5, params)).toBeCloseTo(0);
    expect(scoreResource('coal', 0.6, 0.5, params)).toBeCloseTo(-0.25); // Half too much, divided by 2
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
