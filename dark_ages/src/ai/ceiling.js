/** Compares the AI with the best allocations that a slow search can find. See USAGE, or src/ai/knowledge.md. */

import { DEFAULT_AI_PARAMS } from './aiParams.js';
import { formatTable, readOptions } from './commandLine.js';
import { HeadlessRunner } from './headlessRunner.js';
import { createRandomJobs, getJobs, getTotalJobs, improveJobs, setJobsFromHealthyStart } from './localSearch.js';
import { seededRandom } from './random.js';
import { loadResults, saveResult } from './resultFiles.js';
import { simulate } from './simulation.js';
import { TRAINING_SCENARIOS } from './trainingScenarios.js';

const USAGE = `How far is the settlement AI from the best allocation? From dark_ages/: npm run ai:ceiling -- [options]

Finds good allocations by moving workers around from several starts, then also plays the game with them.
Takes a few minutes per scenario. Results are saved after each one, so running it again continues.

  --rewards balanced,survivalist,expansionist,warlord
  --random-starts 3           Next to starting from the AI's allocation and from that of the in-game auto-assign
  --days 24                   How long to play
  --seeds 3                   How many different harvests to play with
  --search-over-time          Also search for the allocation that is best over all days (slow)
  --file ceiling.json         Where to save, in ga_results/`;

const options = readOptions(USAGE, {
    'rewards': 'balanced,survivalist,expansionist,warlord',
    'random-starts': 3,
    'days': 24,
    'seeds': 3,
    'search-over-time': false,
    'file': 'ceiling.json',
});
const rewardNames = options.rewards.split(',');
const MAX_MEMORY_MB = 2000;

function analyse(scenario) {
    const random = seededRandom(1);
    const runner = new HeadlessRunner(scenario);
    const { settlement } = runner;
    const buildings = settlement.resourceBuildings.map(building => building.name);
    const auto = getJobs(settlement); // Every scenario starts with the in-game auto-assign
    runner.allocateJobs(DEFAULT_AI_PARAMS);
    const ai = getJobs(settlement);
    const aiInTraining = Object.fromEntries(rewardNames.map(name => [name, runner.evaluate(name)]));

    const scoreOnDay0 = (jobs, rewardName) => {
        setJobsFromHealthyStart(settlement, jobs);
        return runner.evaluate(rewardName);
    };
    const starts = [ai, auto, ...Array.from({ length: options['random-starts'] }, () => createRandomJobs(settlement, random))];
    const day0 = {};
    for (const rewardName of rewardNames) {
        const results = starts.map(jobs =>
            improveJobs(jobs, getTotalJobs(settlement), candidate => scoreOnDay0(candidate, rewardName), random));
        const best = results.reduce((a, b) => b.score > a.score ? b : a);
        day0[rewardName] = {
            aiInTraining: aiInTraining[rewardName],
            ai: scoreInNewGame(scenario, ai, rewardName),
            auto: scoreInNewGame(scenario, auto, rewardName),
            best: scoreInNewGame(scenario, best.jobs, rewardName),
            searchScores: results.map(result => result.score),
            bestJobs: best.jobs,
        };
    }
    runner.destroy();

    const play = settings => Array.from({ length: options.seeds }, (_, i) =>
        {
        const { history, ...summary } = simulate(scenario, { days: options.days, seed: i + 1, ...settings });
        return summary;
    });
    const overTime = {
        'AI, held': play({ jobs: ai }),
        'AI, every day': play({ jobs: ai, beforeEachDay: game => game.allocateJobs(DEFAULT_AI_PARAMS) }),
        'auto, held': play({ jobs: auto }),
        'auto, in game': play({ jobs: auto, beforeEachDay: game => { game.settlement.autoManageUnemployed = true; } }),
        ...Object.fromEntries(rewardNames.map(name => [`best ${name}, held`, play({ jobs: day0[name].bestJobs })])),
    };
    let bestOverTimeJobs = null;
    if (options['search-over-time']) {
        const getScore = jobs => simulate(scenario, { jobs, days: options.days, seed: 1 }).rewards.balanced;
        const candidates = [ai, auto, ...rewardNames.map(name => day0[name].bestJobs)].map(jobs => ({ jobs, score: getScore(jobs) }));
        const start = candidates.reduce((a, b) => b.score > a.score ? b : a).jobs;
        bestOverTimeJobs = improveJobs(start, getTotalJobs(settlement), getScore, random).jobs;
        overTime['best over time, held'] = play({ jobs: bestOverTimeJobs });
    }
    return { id: scenario.id, buildings, ai, auto, bestOverTimeJobs, day0, overTime };
}

/** The searches score thousands of allocations in one game. This makes sure that no traces of that are left. */
function scoreInNewGame(scenario, jobs, rewardName) {
    const runner = new HeadlessRunner(scenario);
    try {
        setJobsFromHealthyStart(runner.settlement, jobs);
        return runner.evaluate(rewardName);
    } finally {
        runner.destroy();
    }
}

function average(values) {
    return values.reduce((total, value) => total + value, 0) / values.length;
}

function printSummary(results) {
    for (const rewardName of rewardNames) {
        console.log(`\nDay 0, ${rewardName}`);
        const rows = results.map(({ id, day0 }) => {
            const { aiInTraining, ai, auto, best } = day0[rewardName];
            return [id.replace('ai_training_', ''), aiInTraining, ai, auto, best, best - ai];
        });
        const averages = ['average', ...rows[0].slice(1).map((_, i) => average(rows.map(row => row[i + 1])))];
        console.log(formatTable([['scenario', 'AI in training', 'AI', 'auto', 'best found', 'gap'], ...rows, averages]));
    }
    console.log(`\nAverage over ${options.days} days, all scenarios and seeds`);
    console.log(formatTable([
        ['approach', ...rewardNames, 'health', 'final population', 'lost (%)'],
        ...Object.keys(results[0].overTime).map(approach => {
            const games = results.flatMap(result => result.overTime[approach]);
            return [
                approach,
                ...rewardNames.map(name => average(games.map(game => game.rewards[name]))),
                average(games.map(game => game.averageHealth)),
                average(games.map(game => game.finalPopulation)),
                100 * average(games.map(game => game.lostOnDay ? 1 : 0)),
            ];
        }),
    ]));
}

let results = [];
try {
    results = loadResults(options.file)[0];
    console.log(`Continuing after ${results.length} scenarios in ${options.file}`);
} catch (error) {
    if (error.code !== 'ENOENT') throw error;
}
for (const scenario of TRAINING_SCENARIOS) {
    if (results.some(result => result.id === scenario.id)) continue;
    const startTime = Date.now();
    results.push(analyse(scenario));
    saveResult(options.file, results);
    const memory = Math.round(process.memoryUsage().rss / 1e6);
    console.log(`${scenario.id}: ${Math.round((Date.now() - startTime) / 1000)}s, ${memory} MB`);
    if (memory > MAX_MEMORY_MB) throw Error('Using too much memory. Run this again to continue.');
}
printSummary(results);
