/** Compares the trained parameters of each reward with the hand-set ones. See USAGE. */

import { getAIParams, HAND_SET_AI_PARAMS } from './aiParams.js';
import { formatTable, readOptions } from './commandLine.js';
import { evaluateScenario, fromHealthyStart, HeadlessRunner } from './headlessRunner.js';
import { getJobs } from './localSearch.js';
import { loadResults, saveResult } from './resultFiles.js';
import { simulate } from './simulation.js';
import { HELD_OUT_SCENARIOS, TRAINING_SCENARIOS } from './trainingScenarios.js';

const USAGE = `Compare the trained parameters with the hand-set ones. From dark_ages/:
  node -r ./src/ai/nodeSetup.js src/ai/compareParams.js [options]

Each reward is scored with its own parameters, on day 0 and over some days in which the AI assigns everyone again
every day. Saves after each scenario, so running it again continues.

  --rewards balanced,survivalist,expansionist,warlord
  --scenarios held-out        held-out or training
  --days 24
  --seeds 3
  --file compare_params.json  Where to save, in ga_results/`;

const options = readOptions(USAGE, {
    'rewards': 'balanced,survivalist,expansionist,warlord',
    'scenarios': 'held-out',
    'days': 24,
    'seeds': 3,
    'file': 'compare_params.json',
});
const rewardNames = options.rewards.split(',');
const scenarios = options.scenarios === 'training' ? TRAINING_SCENARIOS : HELD_OUT_SCENARIOS;
const MAX_MEMORY_MB = 2000;

function score(scenario, params, rewardName) {
    const runner = new HeadlessRunner(scenario);
    fromHealthyStart(runner.settlement, () => runner.allocateJobs(params));
    const jobs = getJobs(runner.settlement);
    runner.destroy();
    const games = Array.from({ length: options.seeds }, (_, i) => simulate(scenario, {
        jobs, days: options.days, seed: i + 1, beforeEachDay: game => game.allocateJobs(params),
    }));
    return {
        day0: evaluateScenario(params, scenario, rewardName).fitness,
        overTime: average(games.map(game => game.rewards[rewardName])),
        health: average(games.map(game => game.averageHealth)),
        lost: games.filter(game => game.lostOnDay !== null).length,
    };
}

function average(values) {
    return values.reduce((total, value) => total + value, 0) / values.length;
}

let results = [];
try {
    results = loadResults(options.file)[0];
    console.log(`Continuing after ${results.length} scenarios in ${options.file}`);
} catch (error) {
    if (error.code !== 'ENOENT') throw error;
}
for (const scenario of scenarios) {
    if (results.some(result => result.id === scenario.id)) continue;
    const startTime = Date.now();
    results.push({
        id: scenario.id,
        rewards: Object.fromEntries(rewardNames.map(name => [name, {
            handSet: score(scenario, HAND_SET_AI_PARAMS, name),
            trained: score(scenario, getAIParams(name), name),
        }])),
    });
    saveResult(options.file, results);
    const memory = Math.round(process.memoryUsage().rss / 1e6);
    console.log(`${scenario.id}: ${Math.round((Date.now() - startTime) / 1000)}s, ${memory} MB`);
    if (memory > MAX_MEMORY_MB) throw Error('Using too much memory. Run this again to continue.');
}

console.log(`\n${results.length} ${options.scenarios} scenarios; over ${options.days} days × ${options.seeds} seeds, assigning everyone every day`);
console.log(formatTable([
    ['reward', 'day 0 hand-set', 'day 0 trained', 'over time hand-set', 'over time trained', 'health hand-set', 'health trained', 'lost hand-set', 'lost trained'],
    ...rewardNames.map(name => {
        const get = (which, key) => results.map(result => result.rewards[name][which][key]);
        const games = results.length * options.seeds;
        return [name, average(get('handSet', 'day0')), average(get('trained', 'day0')),
            average(get('handSet', 'overTime')), average(get('trained', 'overTime')),
            average(get('handSet', 'health')), average(get('trained', 'health')),
            `${get('handSet', 'lost').reduce((a, b) => a + b, 0)}/${games}`, `${get('trained', 'lost').reduce((a, b) => a + b, 0)}/${games}`];
    }),
]));
