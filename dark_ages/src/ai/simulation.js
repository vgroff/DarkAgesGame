/**
 * simulation.js
 *
 * Plays a scenario for a number of days, to score an allocation on what happens over time instead of on day 0.
 */

import { HeadlessRunner, fromHealthyStart } from './headlessRunner.js';
import { setJobs } from './localSearch.js';
import { seededRandom } from './random.js';
import { REWARD_FUNCTIONS } from './rewardFunctions.js';

/**
 * @param {object} scenario - should ban events, apart from the harvest
 * @param {object} options
 *   jobs: the allocation to start with (default: the in-game auto-assign)
 *   beforeEachDay: (runner) => void, e.g. to assign the workers again
 *   days, seed
 * @returns {{ rewards, finalPopulation, averageHealth, lostOnDay, days }}
 *   rewards: the average per day, for every reward function. If the settlement rebels, the game is over, and the
 *   remaining days count the same as the last one. lostOnDay is null if that doesn't happen.
 */
export function simulate(scenario, { jobs = null, beforeEachDay = () => {}, days = 24, seed = 1 }) {
    const realRandom = Math.random;
    Math.random = seededRandom(seed);
    const runner = new HeadlessRunner(scenario);
    const { settlement, game } = runner;
    try {
        if (jobs) fromHealthyStart(settlement, () => setJobs(settlement, jobs));
        const history = [];
        for (let day = 1; day <= days && !game.isGameOver; day++) {
            beforeEachDay(runner);
            runner.advanceTick();
            if (!game.isGameOver) history.push(readDay(settlement, game));
        }
        const lostOnDay = game.isGameOver ? history.length + 1 : null;
        while (history.length < days) history.push(history.at(-1));
        const average = getValue => history.reduce((total, day) => total + getValue(day), 0) / days;
        return {
            rewards: Object.fromEntries(Object.keys(REWARD_FUNCTIONS).map(name => [name, average(day => day.rewards[name])])),
            averageHealth: average(day => day.health),
            averagePopulation: average(day => day.population),
            finalPopulation: history.at(-1).population,
            lostOnDay,
            history,
        };
    } finally {
        runner.destroy();
        Math.random = realRandom;
    }
}

function readDay(settlement, game) {
    return {
        rewards: Object.fromEntries(Object.entries(REWARD_FUNCTIONS).map(([name, getReward]) => [name, getReward(settlement, game)])),
        population: settlement.populationSizeExternal.currentValue,
        unemployed: settlement.unemployed.currentValue,
        health: settlement.health.currentValue,
        happiness: settlement.happiness.currentValue,
        jobs: settlement.resourceBuildings.map(building => building.filledJobs.currentValue),
    };
}
