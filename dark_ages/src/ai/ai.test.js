/**
 * ai.test.js
 *
 * The allocations are stored as a snapshot. They also change when the rules of the game change, so after a
 * deliberate change of the rules or the AI, look at the difference and then update it. From dark_ages/:
 *
 *   CI=true npx react-scripts test --watchAll=false --maxWorkers=2 --testPathPattern src/ai -u
 */

import { DEFAULT_AI_PARAMS } from './aiParams.js';
import { HeadlessRunner } from './headlessRunner.js';
import { TRAINING_SCENARIOS } from './trainingScenarios.js';

// jsdom doesn't have these, and variable.js uses them
global.URL.createObjectURL = () => 'blob:mock';
global.URL.revokeObjectURL = () => {};

const ALLOCATORS = {
    standard: {},
    cost: { useCostAdjustedAllocation: true, costAdjustedMode: 'cost' },
    delta: { useCostAdjustedAllocation: true, costAdjustedMode: 'delta' },
};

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
    test.each(Object.keys(ALLOCATORS))('%s allocator: allocations on the training scenarios', name => {
        const params = { ...DEFAULT_AI_PARAMS, ...ALLOCATORS[name] };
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
