/**
 * headlessRunner.js
 *
 * Runs a game without a browser or a running clock, and scores how the AI does in it.
 *
 * A new Game is on day 0, where health and happiness jump to their long-term values straight away and the
 * population is frozen. So the effect of an allocation can be read without advancing the clock.
 */

import Game from '../game_logic/game.js';
import { Logger } from '../game_logic/logger.js';
import { VariableModifier, max } from '../game_logic/UIUtils.js';
import { allocateJobs } from './jobAllocator.js';
import { REWARD_FUNCTIONS, DEFAULT_REWARD_FUNCTION, readMetrics, readRawValues } from './rewardFunctions.js';

export class HeadlessRunner {
    constructor(scenario) {
        this.game = new Game(scenario);
    }

    /** The player's settlement */
    get settlement() {
        return this.game.settlements[0];
    }

    advanceTick() {
        this.game.gameClock.forceTick();
    }

    allocateJobs(params, trace = null) {
        allocateJobs(this.settlement, params, trace);
    }

    evaluate(rewardName = DEFAULT_REWARD_FUNCTION) {
        const rewardFunction = REWARD_FUNCTIONS[rewardName];
        if (!rewardFunction) throw Error(`Unknown reward function: ${rewardName}`);
        return rewardFunction(this.settlement, this.game);
    }

    destroy() {
        this.game.gameClock.killTimer();
        // The log is shared by all games and never shrinks, which adds up over the thousands of games of a training run
        const logger = Logger.getLogger();
        logger.fileLog = [];
        logger.inGameLog = [];
    }
}

/**
 * Change the jobs on day 0, starting from perfect health and happiness.
 *
 * Healthy people produce more food and coal, which keeps them healthy. So one allocation can have several stable
 * outcomes, from healthy to starving, and which one we get depends on where we came from. Coming from the top
 * gives the best outcome that the allocation can sustain, whatever happened before.
 */
export function fromHealthyStart(settlement, changeJobs) {
    const perfect = [settlement.health, settlement.happiness].map(variable => {
        const modifier = new VariableModifier({ name: 'healthy start', startingValue: 1, type: max, customPriority: 1000 });
        variable.addModifier(modifier);
        return { variable, modifier };
    });
    changeJobs();
    perfect.forEach(({ variable, modifier }) => variable.removeModifier(modifier));
}

/**
 * Let the AI assign the workers of one scenario, and score the result on day 0.
 *
 * @returns {{ scenarioId, fitness, metrics, rawMetrics, jobs: { name, workers, totalJobs, output }[] }}
 */
export function evaluateScenario(params, scenario, rewardName = DEFAULT_REWARD_FUNCTION, trace = null) {
    const runner = new HeadlessRunner(scenario);
    try {
        fromHealthyStart(runner.settlement, () => runner.allocateJobs(params, trace));
        return {
            scenarioId: scenario.id,
            fitness: runner.evaluate(rewardName),
            metrics: readMetrics(runner.settlement, runner.game),
            rawMetrics: readRawValues(runner.settlement),
            jobs: runner.settlement.resourceBuildings
                .filter(building => building.totalJobs.currentValue > 0)
                .map(building => ({
                    name: building.name,
                    workers: building.filledJobs.currentValue,
                    totalJobs: building.totalJobs.currentValue,
                    output: building.outputResource.name,
                })),
        };
    } finally {
        runner.destroy();
    }
}

/** Average over scenarios. `fitness` is what the genetic algorithm maximises. */
export function evaluateParams(params, scenarios, rewardName = DEFAULT_REWARD_FUNCTION) {
    const results = scenarios.map(scenario => evaluateScenario(params, scenario, rewardName));
    return {
        fitness: average(results.map(result => result.fitness)),
        metrics: averageEach(results.map(result => result.metrics)),
        rawMetrics: averageEach(results.map(result => result.rawMetrics)),
    };
}

function average(values) {
    return values.reduce((total, value) => total + value, 0) / values.length;
}

/** [{a: 1, b: 2}, {a: 3, b: 4}] -> {a: 2, b: 3} */
function averageEach(objects) {
    return Object.fromEntries(Object.keys(objects[0]).map(key => [key, average(objects.map(object => object[key]))]));
}
