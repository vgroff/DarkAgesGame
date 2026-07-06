/**
 * headlessRunner.js
 *
 * Constructs a Game headlessly (no browser, no React, no setInterval) and
 * provides utilities to advance ticks manually and read reward metrics.
 *
 * How it works:
 *   1. Construct new Game(scenario) — this triggers the full day-1 setup:
 *      - TrendingVariables (happiness, health) snap instantly via forceResetTrend()
 *      - Population is frozen (min/max modifiers on populationSizeChange)
 *      - All buildings are wired, all Variables are settled
 *   2. Call advanceTick() to manually fire one game clock tick (like forceTick())
 *   3. Read reward metrics from settlement Variables
 *
 * The timer is never started (startTimer() is never called), so no setInterval
 * is created. All ticks are driven manually via gameClock.forceTick().
 *
 * Usage:
 *   const runner = new HeadlessRunner(scenarioConfig);
 *   runner.allocateJobs(params);   // assign workers via AI
 *   runner.advanceTick();          // run one tick of production
 *   const score = runner.evaluate(rewardFn);
 *   runner.destroy();              // clean up timer
 */

import Game from '../game_logic/game.js';
import { allocateJobs } from './jobAllocator.js';
import { REWARD_FUNCTIONS, DEFAULT_REWARD_FUNCTION, INDIVIDUAL_METRICS, readRawValues } from './rewardFunctions.js';

export class HeadlessRunner {
    /**
     * @param {object} scenarioConfig - scenario config object (same shape as scenarios.js entries)
     */
    constructor(scenarioConfig) {
        this.game = new Game(scenarioConfig);
        // Never call startTimer() — all ticks are manual
    }

    /**
     * Reset worker assignments back to zero on all resource buildings.
     * Since we evaluate on day 0 (no ticks), allocateJobs() is the only thing
     * that mutates state — it sets filledJobs on buildings. Resetting to 0
     * lets us reuse the same Game instance across multiple evaluations without
     * reconstructing it.
     */
    reset() {
        for (const building of this.settlement.resourceBuildings) {
            building.setNewFilledJobs(0);
        }
    }

    /**
     * The player settlement (settlements[0]).
     * @returns {object} Settlement instance
     */
    get settlement() {
        return this.game.settlements[0];
    }

    /**
     * Advance the game clock by one tick.
     * This triggers all timer subscribers: supply/demand updates, Cumulator banking,
     * TrendingVariable trending, coal demand adjustment, etc.
     */
    advanceTick() {
        this.game.gameClock.forceTick();
    }

    /**
     * Assign workers to buildings using the AI job allocator.
     * @param {object} params - AI params (idealProductionPerCapita, resourceImportance)
     * @param {Array|null} trace - optional array to push per-step trace entries into
     */
    allocateJobs(params, trace = null) {
        allocateJobs(this.settlement, params, trace);
    }

    /**
     * Evaluate the current settlement state using a reward function.
     * @param {string|function} rewardFnOrName - reward function name (from REWARD_FUNCTIONS)
     *   or a custom function (settlement, game) => number
     * @returns {number} reward score
     */
    evaluate(rewardFnOrName = DEFAULT_REWARD_FUNCTION) {
        const fn = typeof rewardFnOrName === 'function'
            ? rewardFnOrName
            : REWARD_FUNCTIONS[rewardFnOrName];
        if (!fn) throw new Error(`Unknown reward function: ${rewardFnOrName}`);
        return fn(this.settlement, this.game);
    }

    /**
     * Run a full evaluation cycle:
     *   1. Assign jobs with given params
     *   2. Advance one tick
     *   3. Return reward score
     *
     * @param {object} params - AI params
     * @param {string|function} rewardFnOrName - reward function
     * @returns {number} reward score
     */
    runEvaluation(params, rewardFnOrName = DEFAULT_REWARD_FUNCTION) {
        this.allocateJobs(params);
        this.advanceTick();
        return this.evaluate(rewardFnOrName);
    }

    /**
     * Clean up: kill the game clock timer to prevent any lingering setInterval.
     * Call this when done with the runner.
     */
    destroy() {
        this.game.gameClock.killTimer();
    }
}

/**
 * Read individual metric values from a settlement for diagnostic logging.
 * Returns an object with named metric scores.
 *
 * @param {object} settlement
 * @param {object} game
 * @returns {object} { support, health, happiness, economic, research, military }
 */
export function readMetrics(settlement, game) {
    return {
        support:   INDIVIDUAL_METRICS.support(settlement, game),
        health:    INDIVIDUAL_METRICS.health(settlement, game),
        happiness: INDIVIDUAL_METRICS.happiness(settlement, game),
        economic:  INDIVIDUAL_METRICS.economic(settlement, game),
        research:  INDIVIDUAL_METRICS.research(settlement, game),
        military:  INDIVIDUAL_METRICS.military(settlement, game),
    };
}

/**
 * Run the job allocator on a single scenario and return the resulting worker
 * assignments as a plain object mapping building name → workers assigned.
 * Useful for inspecting what the AI decided to do on a representative scenario.
 *
 * @param {object} params - AI params
 * @param {object} scenarioConfig - scenario config object
 * @returns {object} { scenarioId, totalWorkers, buildings: [{ name, workers, totalJobs, outputResource }] }
 */
export function getJobAllocation(params, scenarioConfig, rewardFnOrName = DEFAULT_REWARD_FUNCTION) {
    const runner = new HeadlessRunner(scenarioConfig);
    try {
        runner.allocateJobs(params);
        const settlement = runner.settlement;
        const buildings = settlement.resourceBuildings
            .filter(b => b.totalJobs.currentValue > 0)
            .map(b => ({
                name: b.name,
                workers: Math.round(b.filledJobs.currentValue),
                totalJobs: Math.round(b.totalJobs.currentValue),
                outputResource: b.outputResource?.name ?? '?',
            }))
            .sort((a, b) => b.workers - a.workers);
        const fitness = runner.evaluate(rewardFnOrName);
        const metrics = readMetrics(settlement, runner.game);
        return {
            scenarioId: scenarioConfig.id ?? 'unknown',
            totalWorkers: buildings.reduce((s, b) => s + b.workers, 0),
            fitness,
            metrics,
            buildings,
        };
    } finally {
        runner.destroy();
    }
}

/**
 * Evaluate a parameter set across multiple training scenarios and return the
 * average reward plus per-metric averages. This is the fitness function for
 * the genetic algorithm.
 *
 * Day-0 evaluation: Game construction already snaps health/happiness via
 * forceResetTrend(). We just allocate jobs and read the reward immediately —
 * no ticks needed. Supply rates are computed from worker assignments.
 *
 * @param {object} params - AI params to evaluate
 * @param {Array<object>} trainingScenarios - array of scenario config objects
 * @param {string|function} rewardFnOrName - reward function to use
 * @returns {{ fitness: number, metrics: object }} average reward + per-metric averages
 */
export function evaluateParams(params, trainingScenarios, rewardFnOrName = DEFAULT_REWARD_FUNCTION) {
    let totalReward = 0;
    const metricSums = { support: 0, health: 0, happiness: 0, economic: 0, research: 0, military: 0 };
    const rawSums = { support: 0, health: 0, happiness: 0, researchPerCapita: 0, armyStrengthPerCap: 0 };

    for (const scenario of trainingScenarios) {
        const runner = new HeadlessRunner(scenario);
        try {
            // Day-0: allocate jobs then read reward — no tick needed
            runner.allocateJobs(params);
            totalReward += runner.evaluate(rewardFnOrName);
            const m = readMetrics(runner.settlement, runner.game);
            for (const key of Object.keys(metricSums)) metricSums[key] += m[key];
            const r = readRawValues(runner.settlement, runner.game);
            for (const key of Object.keys(rawSums)) rawSums[key] += r[key];
        } finally {
            runner.destroy();
        }
    }

    const n = trainingScenarios.length;
    const metrics = {};
    for (const key of Object.keys(metricSums)) metrics[key] = metricSums[key] / n;
    const rawMetrics = {};
    for (const key of Object.keys(rawSums)) rawMetrics[key] = rawSums[key] / n;

    return { fitness: totalReward / n, metrics, rawMetrics };
}
