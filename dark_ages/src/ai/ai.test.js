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
import { HeadlessRunner } from './headlessRunner.js';
import { inputSatisfactionWithOneMore, scoreProduction } from './jobAllocator.js';
import { seededRandom } from './random.js';
import { QUICK_TRAINING_SCENARIOS, TRAINING_SCENARIOS } from './trainingScenarios.js';

// jsdom doesn't have these, and variable.js uses them
global.URL.createObjectURL = () => 'blob:mock';
global.URL.revokeObjectURL = () => {};

/** Build a game, let the AI assign the workers, and run check(settlement, runner) on the result. */
function withAllocation(scenario, params, check) {
    const runner = new HeadlessRunner(scenario);
    try {
        runner.allocateJobs(params);
        return check(runner.settlement, runner);
    } finally {
        runner.destroy();
    }
}

function describeJobs(settlement) {
    return settlement.resourceBuildings
        .filter(building => building.filledJobs.currentValue > 0)
        .map(building => `${building.name} ${building.filledJobs.currentValue}`)
        .join(', ');
}

describe('allocateJobs', () => {
    test.each(['standard', 'cost', 'delta'])('%s allocator: allocations on the training scenarios', allocator => {
        const params = { ...DEFAULT_AI_PARAMS, allocator };
        const allocations = Object.fromEntries(TRAINING_SCENARIOS.map(scenario =>
            [scenario.id, withAllocation(scenario, params, describeJobs)]
        ));
        expect(allocations).toMatchSnapshot();
    });

    test('does not depend on who was working where before', () => {
        const runner = new HeadlessRunner(TRAINING_SCENARIOS[4]);
        runner.allocateJobs(DEFAULT_AI_PARAMS);
        const first = describeJobs(runner.settlement);
        runner.allocateJobs(DEFAULT_AI_PARAMS);
        expect(describeJobs(runner.settlement)).toBe(first);
        runner.destroy();
    });

    test('employs everyone, within the jobs that there are', () => {
        for (const scenario of TRAINING_SCENARIOS) {
            withAllocation(scenario, DEFAULT_AI_PARAMS, settlement => {
                expect(settlement.unemployed.currentValue).toBe(0);
                for (const building of settlement.resourceBuildings) {
                    expect(building.filledJobs.currentValue).toBeLessThanOrEqual(building.totalJobs.currentValue);
                }
            });
        }
    });
});

test('scoreProduction', () => {
    const coal = { name: 'coal' };
    const wood = { name: 'wood' };
    const settlement = {
        populationSizeExternal: { currentValue: 10 },
        popDemands: { coal: { resource: coal, idealAmount: { currentValue: 0.5 } } },
    };
    const params = {
        idealProductionPerCapita: { coal: 0.8, wood: 0.4 }, // So both want 4 per day for 10 people
        resourceImportance: { coal: 2, wood: 2 },
    };
    for (const resource of [coal, wood]) {
        expect(scoreProduction(0, resource, settlement, params)).toBeCloseTo(2); // Nothing: the importance
        expect(scoreProduction(3, resource, settlement, params)).toBeCloseTo(0.5); // A quarter short, times 2
        expect(scoreProduction(4, resource, settlement, params)).toBeCloseTo(0);
        expect(scoreProduction(6, resource, settlement, params)).toBeCloseTo(-0.25); // Half too much, divided by 2
    }
});

test('a more efficient building needs less input', () => {
    const runner = new HeadlessRunner({ ...TRAINING_SCENARIOS[0], preResearched: ['Using the shavings'] }); // 10% less wood
    const { settlement } = runner;
    const kiln = settlement.getBuildingByName('charcoal kiln');
    const lumberjack = settlement.getBuildingByName("lumberjack's hut");
    settlement.resourceBuildings.forEach(building => building.setNewFilledJobs(0));
    lumberjack.setNewFilledJobs(1);
    kiln.setNewFilledJobs(9);
    const woodNeeded = 10 * kiln.productivity.currentValue * 3 * 0.3 / 1.1; // 10 workers, 3 coal each, 0.3 wood per coal
    expect(inputSatisfactionWithOneMore(kiln, settlement)).toBeCloseTo(lumberjack.totalProduction.currentValue / woodNeeded);
    runner.destroy();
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
