/**
 * Measures ways to not move workers for nothing ("dead zones"), on all training and held-out scenarios. See USAGE.
 *
 * Every day the AI plans, and the gain of the plan is how much closer it brings production to the AI's ideal:
 *   gain = 1 - rateJobs(plan) / rateJobs(current jobs)
 * A policy decides from the gain, or from the size of the plan (moves as a share of the population), how many of the
 * planned moves to make.
 */

import { getAIParams, HAND_SET_AI_PARAMS } from './aiParams.js';
import { formatTable, readOptions } from './commandLine.js';
import { HeadlessRunner, fromHealthyStart } from './headlessRunner.js';
import { moveWorkers, planJobs, rateJobs } from './jobAllocator.js';
import { getJobs } from './localSearch.js';
import { loadResults, saveResult } from './resultFiles.js';
import { simulate } from './simulation.js';
import { HELD_OUT_SCENARIOS, TRAINING_SCENARIOS } from './trainingScenarios.js';

const USAGE = `Compare dead zones for the settlement AI. From dark_ages/:
  node -r ./src/ai/nodeSetup.js src/ai/deadZone.js [options]

Saves after each scenario, so running it again continues.

  --params default            default (balanced) or hand-set
  --days 48
  --seeds 3
  --file dead_zone.json       Where to save, in ga_results/`;

const options = readOptions(USAGE, {
    'params': 'default',
    'days': 48,
    'seeds': 3,
    'file': 'dead_zone.json',
});
const params = options.params === 'hand-set' ? HAND_SET_AI_PARAMS : getAIParams('balanced');
const MAX_MEMORY_MB = 2000;
// A move that is reversed this soon, in the same season, counts as a flip. A season lasts 3 days, and following the
// seasons is no flip: the AI wants more kilns in winter
const UNDONE_WITHIN_DAYS = 3;

/**
 * Each policy: (gain, plannedMoves, population, state) => how many moves to make. `state` is kept between the days of
 * one game. "Near the threshold" compares `threshold` with the gain, or with the size if `bySize`.
 */
const POLICIES = [
    { name: 'every day', decide: (gain, planned) => planned },
    ...[0, 0.02, 0.05, 0.1].map(threshold => ({
        name: `gain >= ${threshold * 100}%`, threshold,
        decide: (gain, planned) => (gain > 0 && gain >= threshold) ? planned : 0,
    })),
    // Smooth: a part of the moves, in proportion to the gain, all of them from `scale` on
    ...[0.05, 0.1].map(scale => ({
        name: `in proportion, all from ${scale * 100}%`, threshold: scale,
        decide: (gain, planned) => Math.round(planned * Math.min(1, Math.max(0, gain) / scale)),
    })),
    // Smooth in time: a small gain that lasts adds up. Moves when the gain summed over the days since the last move
    // reaches the threshold
    ...[0.1].map(threshold => ({
        name: `summed gain >= ${threshold * 100}%`, threshold,
        decide: (gain, planned, population, state) => {
            state.sum = (state.sum ?? 0) + Math.max(0, gain);
            if (state.sum < threshold) return 0;
            state.sum = 0;
            return planned;
        },
    })),
    // By size: only if the plan moves enough people...
    ...[0.02, 0.05].map(threshold => ({
        name: `moves >= ${threshold * 100}% of people`, threshold, bySize: true,
        decide: (gain, planned, population) => planned >= threshold * population ? planned : 0,
    })),
    // ...or smooth: leave out that many moves, and make the rest
    ...[0.01, 0.02, 0.05].map(threshold => ({
        name: `all but ${threshold * 100}% of people`, threshold, bySize: true,
        decide: (gain, planned, population) => Math.max(0, planned - Math.round(threshold * population)),
    })),
];

/** The jobs of the AI on day 0, so that all policies start the same */
function getStartingJobs(scenario) {
    const runner = new HeadlessRunner(scenario);
    try {
        fromHealthyStart(runner.settlement, () => runner.allocateJobs(params));
        return getJobs(runner.settlement);
    } finally {
        runner.destroy();
    }
}

function play(scenario, policy, jobs, seed) {
    const days = [];
    const state = {};
    const { rewards, lostOnDay } = simulate(scenario, {
        jobs, days: options.days, seed,
        beforeEachDay: ({ settlement, game }) => {
            const before = getJobs(settlement);
            const plan = planJobs(settlement, params);
            const current = rateJobs(settlement, before, params);
            const gain = current > 0 ? 1 - rateJobs(settlement, plan, params) / current : 0;
            const count = sign => plan.reduce((total, workers, i) => total + Math.max(0, sign * (workers - before[i])), 0);
            const planned = Math.min(count(1), count(-1)); // Moves from one job to another
            const population = settlement.populationSizeExternal.currentValue;
            const moved = moveWorkers(settlement, plan, policy.decide(gain, planned, population, state));
            const after = getJobs(settlement);
            days.push({ gain, size: planned / Math.max(1, population), moved, population, season: game.gameClock.translatedTime.season,
                changes: after.map((workers, i) => workers - before[i]) });
        },
    });
    return { balanced: rewards.balanced, lost: lostOnDay !== null, ...summarise(days, policy) };
}

/** Per day, as a share of the population: moves, and changes of a building that reverse one of the days before, in the same season */
function summarise(days, { threshold, bySize }) {
    let moved = 0, movedAtNewSeason = 0, undone = 0, changed = 0, nearThreshold = 0;
    days.forEach((day, d) => {
        const population = Math.max(1, day.population);
        moved += day.moved / population;
        if (d > 0 && days[d - 1].season !== day.season) movedAtNewSeason += day.moved / population;
        day.changes.forEach((change, building) => {
            if (change === 0) return;
            changed += Math.abs(change) / population;
            const earlier = days.slice(Math.max(0, d - UNDONE_WITHIN_DAYS), d)
                .filter(other => other.season === day.season).map(other => other.changes[building]).filter(c => c !== 0);
            const last = earlier.at(-1);
            if (last && Math.sign(last) !== Math.sign(change)) undone += Math.min(Math.abs(last), Math.abs(change)) / population;
        });
        const measured = bySize ? day.size : day.gain;
        if (threshold && measured >= threshold / 2 && measured <= threshold * 2) nearThreshold++;
    });
    return {
        movedPerDay: moved / days.length,
        atNewSeason: moved > 0 ? movedAtNewSeason / moved : 0,
        undonePerDay: undone / days.length,
        undoneShare: changed > 0 ? undone / (changed / 2) : 0,
        nearThreshold: nearThreshold / days.length,
        gains: days.map(day => day.gain),
        sizes: days.map(day => day.size),
    };
}

function analyse(scenario) {
    const jobs = getStartingJobs(scenario);
    return {
        id: scenario.id,
        policies: Object.fromEntries(POLICIES.map(policy => [policy.name,
            Array.from({ length: options.seeds }, (_, i) => play(scenario, policy, jobs, i + 1))])),
    };
}

function average(values) {
    return values.reduce((total, value) => total + value, 0) / values.length;
}

function percentile(values, p) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

function printSummary(results) {
    const percent = value => `${(100 * value).toFixed(1)}%`;
    console.log(`\n${results.length} scenarios × ${options.seeds} seeds × ${options.days} days. Shares are of the population, per day`);
    // A lost game counts its last day for the rest, which outweighs everything else. So also without the games
    // that any policy lost
    const isKept = results.map(result => Array.from({ length: options.seeds }, (_, seed) =>
        POLICIES.every(({ name }) => !result.policies[name][seed].lost)));
    console.log(`"kept": the ${isKept.flat().filter(Boolean).length} games that no policy lost`);
    console.log(formatTable([
        ['policy', 'balanced', 'kept', 'lost', 'moved', 'of which at a new season', 'undone in the same season', 'of all changes', 'days near threshold'],
        ...POLICIES.map(({ name }) => {
            const games = results.flatMap(result => result.policies[name]);
            const kept = results.flatMap((result, i) => result.policies[name].filter((_, seed) => isKept[i][seed]));
            return [name, average(games.map(game => game.balanced)), average(kept.map(game => game.balanced)),
                `${games.filter(game => game.lost).length}/${games.length}`,
                percent(average(games.map(game => game.movedPerDay))), percent(average(games.map(game => game.atNewSeason))),
                percent(average(games.map(game => game.undonePerDay))),
                percent(average(games.map(game => game.undoneShare))), percent(average(games.map(game => game.nearThreshold)))];
        }),
    ]));
    const gains = results.flatMap(result => result.policies['every day'].flatMap(game => game.gains.slice(1)));
    console.log(`\nGain of the plan when moving every day (from day 2): ${[0.1, 0.25, 0.5, 0.75, 0.9, 0.99]
        .map(p => `p${p * 100} ${percent(percentile(gains, p))}`).join(', ')}`);
    console.log(`Below 0 (the AI's own measure says the plan is worse): ${percent(gains.filter(gain => gain < 0).length / gains.length)} of the days`);
    const sizes = results.flatMap(result => result.policies['every day'].flatMap(game => game.sizes.slice(1)));
    console.log(`Size of the plan (moves / people) when moving every day (from day 2): ${[0.25, 0.5, 0.75, 0.9, 0.99]
        .map(p => `p${p * 100} ${percent(percentile(sizes, p))}`).join(', ')}; 0 on ${percent(sizes.filter(size => size === 0).length / sizes.length)} of the days`);
}

let results = [];
try {
    results = loadResults(options.file)[0];
    console.log(`Continuing after ${results.length} scenarios in ${options.file}`);
} catch (error) {
    if (error.code !== 'ENOENT') throw error;
}
for (const scenario of [...TRAINING_SCENARIOS, ...HELD_OUT_SCENARIOS]) {
    if (results.some(result => result.id === scenario.id)) continue;
    const startTime = Date.now();
    results.push(analyse(scenario));
    saveResult(options.file, results);
    const memory = Math.round(process.memoryUsage().rss / 1e6);
    console.log(`${scenario.id}: ${Math.round((Date.now() - startTime) / 1000)}s, ${memory} MB`);
    if (memory > MAX_MEMORY_MB) throw Error('Using too much memory. Run this again to continue.');
}
printSummary(results);
