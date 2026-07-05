/**
 * geneticAlgorithm.js
 *
 * Genetic algorithm for tuning AI job allocator parameters.
 *
 * Each individual is a flat array of numbers (see aiParams.js: paramsToArray/arrayToParams).
 * Fitness is the average reward across all training scenarios.
 *
 * Algorithm:
 *   1. Initialise population from DEFAULT_AI_PARAMS with Gaussian noise
 *   2. Evaluate fitness of each individual
 *   3. Select parents via tournament selection
 *   4. Produce offspring via uniform crossover + Gaussian mutation
 *   5. Elitism: top N individuals survive unchanged
 *   6. Repeat for N generations
 *
 * Usage (Node.js, no browser required):
 *
 *   import { runGA } from './geneticAlgorithm.js';
 *   import { TRAINING_SCENARIOS } from './trainingScenarios.js';
 *
 *   const result = await runGA({
 *       trainingScenarios: TRAINING_SCENARIOS,
 *       rewardFunction: 'balanced',
 *       generations: 100,
 *       populationSize: 50,
 *       onGeneration: (gen, best) => console.log(`Gen ${gen}: ${best.fitness.toFixed(4)}`),
 *   });
 *   console.log('Best params:', result.bestParams);
 */

import {
    DEFAULT_AI_PARAMS,
    paramsToArray,
    arrayToParams,
    clampParams,
    AI_RESOURCE_NAMES,
} from './aiParams.js';
import { evaluateParams } from './headlessRunner.js';
import { TRAINING_SCENARIOS, SEED_TRAINING_SCENARIOS } from './trainingScenarios.js';

// ---------------------------------------------------------------------------
// GA configuration defaults
// ---------------------------------------------------------------------------

const GA_DEFAULTS = {
    populationSize:       50,
    generations:          200,
    eliteCount:           2,       // top N individuals survive unchanged
    tournamentSize:       3,       // k for tournament selection
    mutationRate:         0.15,    // probability of mutating each gene
    mutationSigma:        0.15,    // Gaussian noise std dev as fraction of current value
    crossoverRate:        0.7,     // probability of crossover vs cloning
    rewardFunction:       'balanced',
    trainingScenarios:    TRAINING_SCENARIOS,
    scenariosPerGeneration: null,  // if set, randomly sample this many scenarios per generation
    seedScenarios:        null,    // if set, use these fixed scenarios for initial population eval
    seedParams:           null,    // if set, array of params objects to seed the initial population
    onGeneration:         null,    // optional callback: (generation, bestIndividual) => void
    onInitialPopulation:  null,    // optional callback: (population) => void — fired after initial eval
    onDone:               null,    // optional callback: (result) => void
};

// ---------------------------------------------------------------------------
// Individual helpers
// ---------------------------------------------------------------------------

/**
 * Creates an initial population by perturbing DEFAULT_AI_PARAMS with Gaussian noise.
 * The first individual is the unperturbed default (seeding the population with a
 * reasonable starting point).
 *
 * @param {number} size - population size
 * @returns {number[][]} array of gene arrays
 */
function initPopulation(size) {
    const defaultGenes = paramsToArray(DEFAULT_AI_PARAMS);
    const population = [defaultGenes.slice()]; // first individual = exact default

    for (let i = 1; i < size; i++) {
        const genes = defaultGenes.map(v => {
            // Perturb by ±50% with Gaussian noise
            const noise = gaussianRandom(0, 0.5 * v);
            return Math.max(0.001, v + noise);
        });
        population.push(genes);
    }
    return population;
}

/**
 * Evaluates the fitness of a single individual.
 *
 * @param {number[]} genes - flat gene array
 * @param {Array<object>} trainingScenarios
 * @param {string|function} rewardFunction
 * @returns {number} fitness score
 */
/**
 * Evaluates the fitness of a single individual.
 * Returns { fitness, metrics } from evaluateParams.
 *
 * @param {number[]} genes - flat gene array
 * @param {Array<object>} trainingScenarios
 * @param {string|function} rewardFunction
 * @returns {{ fitness: number, metrics: object }}
 */
function evaluateIndividual(genes, trainingScenarios, rewardFunction) {
    const params = clampParams(arrayToParams(genes));
    return evaluateParams(params, trainingScenarios, rewardFunction);
}

/**
 * Tournament selection: pick k individuals at random, return the best.
 *
 * @param {Array<{genes, fitness}>} population - evaluated population
 * @param {number} k - tournament size
 * @returns {{genes, fitness}} winner
 */
function tournamentSelect(population, k) {
    let best = null;
    for (let i = 0; i < k; i++) {
        const candidate = population[Math.floor(Math.random() * population.length)];
        if (!best || candidate.fitness > best.fitness) {
            best = candidate;
        }
    }
    return best;
}

/**
 * Uniform crossover: each gene independently taken from either parent.
 *
 * @param {number[]} genesA
 * @param {number[]} genesB
 * @returns {number[]} offspring genes
 */
function uniformCrossover(genesA, genesB) {
    return genesA.map((a, i) => Math.random() < 0.5 ? a : genesB[i]);
}

/**
 * Gaussian mutation: each gene mutated with probability mutationRate.
 * Noise is proportional to the gene's current value (relative perturbation).
 *
 * @param {number[]} genes
 * @param {number} mutationRate - probability per gene
 * @param {number} sigma - std dev as fraction of gene value
 * @returns {number[]} mutated genes (new array)
 */
function mutate(genes, mutationRate, sigma) {
    return genes.map(v => {
        if (Math.random() < mutationRate) {
            const noise = gaussianRandom(0, sigma * Math.abs(v));
            return Math.max(0.001, v + noise);
        }
        return v;
    });
}

/**
 * Box-Muller transform for Gaussian random numbers.
 */
function gaussianRandom(mean, stdDev) {
    const u1 = Math.random();
    const u2 = Math.random();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return mean + stdDev * z;
}

// ---------------------------------------------------------------------------
// Main GA runner
// ---------------------------------------------------------------------------

/**
 * Run the genetic algorithm.
 *
 * @param {object} options - GA configuration (see GA_DEFAULTS)
 * @returns {object} result: { bestParams, bestFitness, history, finalPopulation }
 */
export function runGA(options = {}) {
    const cfg = { ...GA_DEFAULTS, ...options };

    const {
        populationSize, generations, eliteCount, tournamentSize,
        mutationRate, mutationSigma, crossoverRate,
        rewardFunction, trainingScenarios,
        scenariosPerGeneration, seedScenarios, seedParams,
        onGeneration, onInitialPopulation, onDone,
    } = cfg;

    // Helper: sample k scenarios at random (without replacement) from the full set
    const sampleScenarios = (k) => {
        if (!k || k >= trainingScenarios.length) return trainingScenarios;
        const shuffled = trainingScenarios.slice().sort(() => Math.random() - 0.5);
        return shuffled.slice(0, k);
    };

    // Initialise population — optionally seed with known-good params from a previous run
    const baseGenes = initPopulation(populationSize);
    if (seedParams && seedParams.length > 0) {
        // Replace the first N individuals with (slightly perturbed) versions of seed params
        for (let i = 0; i < Math.min(seedParams.length, populationSize); i++) {
            const seedGenes = paramsToArray(seedParams[i]);
            // Perturb slightly so seeds don't all start identical
            baseGenes[i] = seedGenes.map(v => {
                const noise = gaussianRandom(0, 0.1 * Math.abs(v));
                return Math.max(0.001, v + noise);
            });
        }
        // First seed is unperturbed (exact best from previous run)
        baseGenes[0] = paramsToArray(seedParams[0]);
    }
    let population = baseGenes.map(genes => ({
        genes,
        fitness: null,
        metrics: null,
    }));

    // Evaluate initial population:
    // - If seedScenarios provided, use those (fixed representative set)
    // - Otherwise fall back to per-gen sampling (or full set if no sampling configured)
    const initScenarios = seedScenarios ?? sampleScenarios(scenariosPerGeneration);
    for (const individual of population) {
        const result = evaluateIndividual(individual.genes, initScenarios, rewardFunction);
        individual.fitness = result.fitness;
        individual.metrics = result.metrics;
    }

    if (onInitialPopulation) onInitialPopulation(population.slice());

    const history = []; // best fitness per generation
    const generationBests = []; // genes of best individual from each generation

    for (let gen = 0; gen < generations; gen++) {
        // Sort by fitness descending
        population.sort((a, b) => b.fitness - a.fitness);

        // Sample scenarios for this generation (stochastic subsampling if configured)
        const genScenarios = sampleScenarios(scenariosPerGeneration);

        // Build next generation
        const nextGen = [];

        // Elitism: carry over top individuals, re-evaluated on this generation's scenarios
        for (let i = 0; i < eliteCount && i < population.length; i++) {
            const evalResult = evaluateIndividual(population[i].genes, genScenarios, rewardFunction);
            nextGen.push({
                genes: population[i].genes.slice(),
                fitness: evalResult.fitness,
                metrics: evalResult.metrics,
            });
        }

        // Fill rest with offspring
        while (nextGen.length < populationSize) {
            const parentA = tournamentSelect(population, tournamentSize);
            let childGenes;

            if (Math.random() < crossoverRate) {
                const parentB = tournamentSelect(population, tournamentSize);
                childGenes = uniformCrossover(parentA.genes, parentB.genes);
            } else {
                childGenes = parentA.genes.slice();
            }

            childGenes = mutate(childGenes, mutationRate, mutationSigma);

            const evalResult = evaluateIndividual(childGenes, genScenarios, rewardFunction);
            nextGen.push({ genes: childGenes, fitness: evalResult.fitness, metrics: evalResult.metrics });
        }

        population = nextGen;

        // Report best of the completed generation (after offspring evaluated)
        population.sort((a, b) => b.fitness - a.fitness);
        const best = population[0];
        history.push({ generation: gen, fitness: best.fitness, metrics: best.metrics });
        generationBests.push(best.genes.slice()); // track for final tournament

        if (onGeneration) {
            onGeneration(gen, {
                fitness: best.fitness,
                metrics: best.metrics,
                params: clampParams(arrayToParams(best.genes.slice())),
            });
        }
    }

    // Final tournament: re-evaluate the best individual from each generation on the seed scenarios,
    // then pick the overall winner. This gives a fair comparison across generations despite
    // stochastic per-generation scenario sampling.
    const evalScenarios = seedScenarios ?? trainingScenarios;
    let tournamentWinner = null;
    let tournamentWinnerFitness = -Infinity;
    for (const genes of generationBests) {
        const evalResult = evaluateIndividual(genes, evalScenarios, rewardFunction);
        if (evalResult.fitness > tournamentWinnerFitness) {
            tournamentWinnerFitness = evalResult.fitness;
            tournamentWinner = { genes, fitness: evalResult.fitness, metrics: evalResult.metrics };
        }
    }

    // Final sort of last population
    population.sort((a, b) => b.fitness - a.fitness);
    const bestParams = clampParams(arrayToParams(tournamentWinner.genes.slice()));

    const result = {
        bestParams,
        bestFitness: tournamentWinner.fitness,
        bestMetrics: tournamentWinner.metrics,
        history,
        finalPopulation: population.map(ind => ({
            params: clampParams(arrayToParams(ind.genes.slice())),
            fitness: ind.fitness,
            metrics: ind.metrics,
        })),
    };

    if (onDone) onDone(result);
    return result;
}

/**
 * Convenience: run GA with quick training scenarios for fast iteration.
 * Uses QUICK_TRAINING_SCENARIOS (2 scenarios instead of 36).
 */
export function runQuickGA(options = {}) {
    // Import inline to avoid circular dependency issues at module load time
    const { QUICK_TRAINING_SCENARIOS } = require('./trainingScenarios.js');
    return runGA({
        trainingScenarios: QUICK_TRAINING_SCENARIOS,
        generations: 50,
        populationSize: 20,
        ...options,
    });
}
