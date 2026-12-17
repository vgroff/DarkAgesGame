/**
 * characterisation.test.js
 *
 * Runs the whole game headlessly for a few years with a seeded Math.random, and checks things that
 * should always hold (no NaN, same seed gives same result, subscriptions don't pile up).
 *
 * No expected numbers are stored here, because bug fixes will move them. To see exactly what a change
 * does to the numbers, dump the trajectories before and after it and diff the two files. From dark_ages/:
 *
 *   CI=true TRAJECTORY_FILE=C:/somewhere/before.json npx react-scripts test --watchAll=false --testPathPattern characterisation
 */

import fs from 'fs';
import Game from './game';
import { SCENARIOS } from './scenarios';
import { countSubscriptions as countSubscriptionsOf, expectedValue, findVariablesAndModifiers } from '../playtest/gameObjects';
import { withSeededRandom } from '../playtest/seededRandom';

// jsdom doesn't have these, and variable.js uses them
global.URL.createObjectURL = () => 'blob:mock';
global.URL.revokeObjectURL = () => {};

const TICKS = 36; // 3 years
const KEY_RESOURCES = ['food', 'coal', 'wood', 'stone', 'iron', 'labour time', 'research', 'iron tools'];

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Pick the first choice of any event waiting for one, then drop whatever else is pausing the clock. */
function resolveForcedPauses(game) {
    game.settlements.forEach(settlement => settlement.settlementEvents.forEach(event => {
        if (event.isActive() && !event.appliedChoice) {
            const choices = event.getEventChoices();
            if (choices.length > 0) {
                event.applyChoice(choices[0]);
            }
        }
    }));
    game.gameClock.forceStops = [];
}

const countSubscriptions = game => countSubscriptionsOf(findVariablesAndModifiers(game));

function readState(game) {
    return {
        day: game.gameClock.currentValue,
        treasury: game.treasury.currentValue,
        settlements: game.settlements.map(s => ({
            population: s.populationSizeInternal.currentValue,
            happiness: s.happiness.currentValue,
            health: s.health.currentValue,
            support: s.support.currentValue,
            productivity: s.generalProductivity.currentValue,
            jobsTaken: s.jobsTaken.variable.currentValue,
            activeEvents: s.settlementEvents.filter(event => event.isActive()).map(event => event.name),
            ...Object.fromEntries(KEY_RESOURCES.map(name =>
                [name, s.resourceStorages.find(storage => storage.resource.name === name).amount.currentValue]
            )),
        })),
    };
}

/**
 * Build a game and run it. Returns the state after every tick, the subscription count after every tick,
 * and any errors thrown by a tick.
 * onTick(game) runs after each tick, e.g. to act like a player.
 */
function runGame({ scenario, seed = 1, ticks = TICKS, onTick = () => {} }) {
    return withSeededRandom(seed, () => {
        const game = new Game(scenario);
        const trajectory = [readState(game)];
        const subscriptionCounts = [countSubscriptions(game)];
        const errors = [];
        for (let i = 0; i < ticks; i++) {
            resolveForcedPauses(game);
            try {
                game.gameClock.forceTick();
            } catch (error) {
                errors.push(`day ${game.gameClock.currentValue}: ${error.message}`);
            }
            resolveForcedPauses(game);
            onTick(game);
            trajectory.push(readState(game));
            subscriptionCounts.push(countSubscriptions(game));
        }
        return { game, trajectory, subscriptionCounts, errors };
    });
}

/** Keep everyone employed, like an attentive player. */
const fillJobs = game => game.settlements.forEach(settlement => settlement.adjustJobs());

const CASES = {
    'newGame': { scenario: SCENARIOS.newGame },
    'newGame, jobs kept filled': { scenario: SCENARIOS.newGame, onTick: fillJobs },
    'testScenario': { scenario: SCENARIOS.testScenario },
    'testScenario, jobs kept filled': { scenario: SCENARIOS.testScenario, onTick: fillJobs, seed: 2 },
    // The harvest ignores the event ban, so it still happens here
    'testScenario, no random events': { scenario: { ...SCENARIOS.testScenario, eventBanUntilDay: 1000 } },
};

// ─── Tests ────────────────────────────────────────────────────────────────────

beforeAll(() => {
    jest.useFakeTimers();
});
beforeEach(() => {
    ['log', 'warn', 'error'].forEach(level => jest.spyOn(console, level).mockImplementation(() => {}));
});
afterAll(() => {
    jest.useRealTimers();
});

describe.each(Object.entries(CASES))('%s', (name, options) => {
    let result;
    beforeAll(() => {
        result = runGame(options);
    });

    test('every value is a finite number on every tick', () => {
        const badValues = [];
        JSON.stringify(result.trajectory, (key, value) => {
            if (typeof value === 'number' && !Number.isFinite(value)) badValues.push(key);
            return value;
        });
        expect(badValues).toEqual([]);
        expect(result.errors).toEqual([]);
        expect(result.trajectory).toHaveLength(TICKS + 1);
        expect(result.trajectory[TICKS].day).toBe(TICKS);
    });

    test('the same seed gives the same trajectory', () => {
        expect(runGame(options).trajectory).toEqual(result.trajectory);
    });
});

test('subscriptions do not pile up over time', () => {
    // No random events, as those legitimately add and remove things
    const { subscriptionCounts } = runGame(CASES['testScenario, no random events']);
    expect(subscriptionCounts[TICKS]).toBeLessThanOrEqual(subscriptionCounts[0]);
});

test('changing the number of workers many times does not leak subscriptions', () => {
    const { game } = runGame({ scenario: SCENARIOS.testScenario, ticks: 0 });
    const building = game.settlements[0].resourceBuildings[0];
    const jobs = building.filledJobs.currentValue;
    building.setNewFilledJobs(jobs - 1);
    const before = countSubscriptions(game);
    for (let i = 0; i < 200; i++) {
        building.setNewFilledJobs(i % 2 ? jobs - 1 : jobs);
    }
    expect(countSubscriptions(game)).toBe(before);
});

test('every Variable matches its own base value and modifiers after every tick', () => {
    // Catches changes that were not passed on to everything that depends on them
    const outdated = [];
    const findOutdated = game => findVariablesAndModifiers(game).variables.forEach(variable => {
        const expected = expectedValue(variable);
        // With one person fewer there is a bit more food for the others, which can be just enough to keep that person
        // alive. The population then flips back and forth until Variable gives up, so it may be one off for a day.
        if (variable.name === 'population size' && Math.abs(variable.currentValue - expected) <= 1) return;
        if (Math.abs(variable.currentValue - expected) > 1e-3 * Math.max(1, Math.abs(expected))) {
            outdated.push(`day ${game.gameClock.currentValue}: ${variable.name} is ${variable.currentValue}, should be ${expected}`);
        }
    });
    runGame({ ...CASES['testScenario, no random events'], onTick: findOutdated });
    expect(outdated).toEqual([]);
});

if (process.env.TRAJECTORY_FILE) {
    test('dump trajectories', () => {
        const dump = {};
        for (const [name, options] of Object.entries(CASES)) {
            const { trajectory, subscriptionCounts, errors } = runGame(options);
            dump[name] = { trajectory, subscriptionCounts, errors };
        }
        fs.writeFileSync(process.env.TRAJECTORY_FILE, JSON.stringify(dump, null, 1));
    });
}
