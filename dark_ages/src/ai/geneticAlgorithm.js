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
import os from 'os';
import path from 'path';
import { Worker } from 'worker_threads';

// ---------------------------------------------------------------------------
// GA configuration defaults
// ---------------------------------------------------------------------------

const GA_DEFAULTS = {
    populationSize:         50,
    generations:            200,
    eliteCount:             3,       // top N individuals survive unchanged
    tournamentSize:         4,       // k for tournament selection
    mutationRate:           0.15,    // probability of mutating each gene
    mutationSigma:          0.15,    // Gaussian noise std dev as fraction of current value
    crossoverRate:          0.7,     // probability of crossover vs cloning
    rewardFunction:         'balanced',
    trainingScenarios:      TRAINING_SCENARIOS,
    scenariosPerGeneration: null,    // if set, randomly sample this many scenarios per generation
    seedScenarios:          null,    // if set, use these fixed scenarios for initial population eval
    seedParams:             null,    // if set, array of params objects to seed the initial population
    seedPerturbation:       1.0,     // probability [0,1] that each seed (slots 1+) is perturbed
    seedSigma:              0.1,     // Gaussian sigma as fraction of gene value when perturbing seeds
    numWorkers:             null,    // null = auto (os.cpus().length), 1 = synchronous, N = N workers
    evalEvery:              0,       // if > 0, run full tournament on evalScenarios every N gens and call onCheckpoint
    allocatorOptions:       null,    // if set, merged into params after gene decode (e.g. { useCostAdjustedAllocation: true })
    onGeneration:           null,    // optional callback: (generation, bestIndividual) => void
    onInitialPopulation:    null,    // optional callback: (population) => void — fired after initial eval
    onCheckpoint:           null,    // optional callback: (result, generation) => void — fired every evalEvery gens
    onDone:                 null,    // optional callback: (result) => void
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
function evaluateIndividual(genes, trainingScenarios, rewardFunction, allocatorOptions = null) {
    const params = clampParams(arrayToParams(genes));
    if (allocatorOptions) Object.assign(params, allocatorOptions);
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
// Parallel population evaluator
// ---------------------------------------------------------------------------

/**
 * Evaluate a batch of individuals in parallel using worker_threads.
 *
 * Splits `individuals` into `numWorkers` chunks, spawns one Worker per chunk,
 * and collects { fitness, metrics } results. Falls back to synchronous
 * evaluation if numWorkers <= 1 or worker_threads is unavailable.
 *
 * @param {Array<{genes: number[]}>} individuals - population to evaluate
 * @param {object[]} scenarios - training scenarios
 * @param {string|function} rewardFunction - reward function name or fn
 * @param {number} numWorkers - number of parallel workers (1 = synchronous)
 * @returns {Promise<Array<{fitness: number, metrics: object}>>}
 */
async function evaluatePopulationParallel(individuals, scenarios, rewardFunction, numWorkers, allocatorOptions = null) {
    // Synchronous fallback
    if (numWorkers <= 1) {
        return individuals.map(ind => evaluateIndividual(ind.genes, scenarios, rewardFunction, allocatorOptions));
    }

    // Clamp workers to population size (no point having more workers than individuals)
    const actualWorkers = Math.min(numWorkers, individuals.length);

    // Split individuals into chunks — one chunk per worker
    const chunks = [];
    const chunkSize = Math.ceil(individuals.length / actualWorkers);
    for (let i = 0; i < individuals.length; i += chunkSize) {
        chunks.push(individuals.slice(i, i + chunkSize));
    }

    const workerScript = path.join(__dirname, 'gaWorker.js');

    // Dispatch all chunks in parallel
    const chunkPromises = chunks.map(chunk => new Promise((resolve, reject) => {
        const tasks = chunk.map(ind => ({
            genes: ind.genes,
            scenarios,
            rewardFunction: typeof rewardFunction === 'string' ? rewardFunction : 'balanced',
            allocatorOptions: allocatorOptions ?? null,
        }));

        const worker = new Worker(workerScript, { workerData: { tasks } });

        worker.on('message', msg => {
            if (msg.error) {
                reject(new Error(`Worker error: ${msg.error}`));
            } else {
                resolve(msg.results);
            }
        });
        worker.on('error', reject);
        worker.on('exit', code => {
            if (code !== 0) reject(new Error(`Worker exited with code ${code}`));
        });
    }));

    // Flatten results back into original order
    const chunkResults = await Promise.all(chunkPromises);
    return chunkResults.flat();
}

// ---------------------------------------------------------------------------
// Main GA runner
// ---------------------------------------------------------------------------

/**
 * Run the genetic algorithm.
 *
 * Returns a Promise when numWorkers > 1 (parallel), or a plain value when
 * numWorkers === 1 (synchronous, backward-compatible).
 *
 * @param {object} options - GA configuration (see GA_DEFAULTS)
 * @returns {object|Promise<object>} result: { bestParams, bestFitness, history, finalPopulation }
 */
export function runGA(options = {}) {
    const cfg = { ...GA_DEFAULTS, ...options };

    // Resolve number of workers:
    //   GA_WORKERS env var overrides option; null/undefined → auto (cpu count); 1 → sync
    const envWorkers = process.env.GA_WORKERS !== undefined ? parseInt(process.env.GA_WORKERS) : null;
    const numWorkers = envWorkers !== null ? envWorkers : (cfg.numWorkers ?? os.cpus().length);

    if (numWorkers <= 1) {
        // Synchronous path — backward-compatible, no Promises
        return runGASync(cfg);
    }
    // Parallel async path
    return runGAAsync(cfg, numWorkers);
}

// ---------------------------------------------------------------------------
// Shared population initialisation helper
// ---------------------------------------------------------------------------

/**
 * Build the initial population gene arrays, optionally seeded from previous runs.
 *
 * Slot 0 is always DEFAULT_AI_PARAMS (the first entry of seedParams), exact and unperturbed.
 * Slots 1..N-1 (where N = seedParams.length) are seeds from previous runs. Each seed is
 * independently perturbed with probability `seedPerturbation` (coin toss per seed). When
 * perturbed, Gaussian noise with sigma = `seedSigma × |v|` is applied to each gene.
 *
 * If populationSize > seedParams.length, the remaining slots are filled by uniform crossover
 * of two randomly-chosen seeds followed by Gaussian mutation (sigma = seedSigma). This ensures
 * the whole population explores the neighbourhood of the loaded seeds rather than falling back
 * to DEFAULT_AI_PARAMS variants.
 *
 * If no seedParams are provided, the full population is initialised from DEFAULT_AI_PARAMS
 * with ±50% Gaussian noise (via `initPopulation`).
 *
 * @param {number} populationSize
 * @param {object[]|null} seedParams - array of params objects; slot 0 = DEFAULT_AI_PARAMS
 * @param {number} seedPerturbation - probability [0,1] that each seed (slots 1+) is perturbed
 * @param {number} seedSigma - Gaussian sigma as fraction of gene value when perturbing
 * @private
 */
function buildInitialPopulation(populationSize, seedParams, seedPerturbation = 1.0, seedSigma = 0.1) {
    const baseGenes = initPopulation(populationSize);
    if (seedParams && seedParams.length > 0) {
        // Convert all seed params to gene arrays once
        const allSeedGenes = seedParams.map(p => paramsToArray(p));

        // Slots 0..min(seeds,pop)-1: place seeds directly (slot 0 always exact)
        for (let i = 0; i < Math.min(allSeedGenes.length, populationSize); i++) {
            const seedGenes = allSeedGenes[i];
            if (i === 0) {
                // Slot 0 (DEFAULT_AI_PARAMS) is always exact — never perturbed
                baseGenes[0] = seedGenes.slice();
            } else {
                // Slots 1+: perturb with probability seedPerturbation
                if (Math.random() < seedPerturbation) {
                    baseGenes[i] = seedGenes.map(v => {
                        const noise = gaussianRandom(0, seedSigma * Math.abs(v));
                        return Math.max(0.001, v + noise);
                    });
                } else {
                    // Exact copy — no perturbation
                    baseGenes[i] = seedGenes.slice();
                }
            }
        }

        // Remaining slots (when populationSize > seeds): breed from seeds rather than
        // falling back to DEFAULT_AI_PARAMS variants. Each extra slot is a crossover of
        // two randomly-chosen seeds, then mutated with seedSigma noise.
        for (let i = allSeedGenes.length; i < populationSize; i++) {
            const parentA = allSeedGenes[Math.floor(Math.random() * allSeedGenes.length)];
            const parentB = allSeedGenes[Math.floor(Math.random() * allSeedGenes.length)];
            // Uniform crossover between two seeds
            const crossed = parentA.map((a, j) => Math.random() < 0.5 ? a : parentB[j]);
            // Always perturb the bred offspring (they're meant to explore around the seeds)
            baseGenes[i] = crossed.map(v => {
                const noise = gaussianRandom(0, seedSigma * Math.abs(v));
                return Math.max(0.001, v + noise);
            });
        }
    }
    return baseGenes.map(genes => ({ genes, fitness: null, metrics: null }));
}

// ---------------------------------------------------------------------------
// Checkpoint result builder (shared by sync and async runners)
// ---------------------------------------------------------------------------

/**
 * Build a checkpoint result object from pre-evaluated tournament results.
 * Used by both runGASync and runGAAsync to produce periodic checkpoint saves.
 *
 * @param {number[][]} generationBests - gene arrays, one per generation so far
 * @param {Array<{fitness,metrics}>} evalResults - evaluated results for each entry in generationBests
 * @param {Array<{genes,fitness,metrics}>} currentPopulation - current population
 * @param {number} initialBestFitness
 * @param {object} initialBestMetrics
 * @param {Array<{generation,fitness,metrics}>} historySlice - history up to this point
 * @param {number} atGeneration - 0-based generation index of this checkpoint
 * @returns {object} checkpoint result (same shape as final result, plus `checkpointGeneration`)
 * @private
 */
function buildCheckpointResult(
    generationBests, evalResults, currentPopulation,
    initialBestFitness, initialBestMetrics, historySlice, atGeneration
) {
    let winner = null;
    let winnerFitness = -Infinity;
    for (let i = 0; i < generationBests.length; i++) {
        const { fitness, metrics, rawMetrics } = evalResults[i];
        if (fitness > winnerFitness) {
            winnerFitness = fitness;
            winner = { genes: generationBests[i], fitness, metrics, rawMetrics };
        }
    }

    const sortedPop = currentPopulation.slice().sort((a, b) => b.fitness - a.fitness);
    return {
        checkpointGeneration: atGeneration,
        bestParams: clampParams(arrayToParams(winner.genes.slice())),
        bestFitness: winner.fitness,
        bestMetrics: winner.metrics,
        bestRawMetrics: winner.rawMetrics,
        initialBestFitness,
        initialBestMetrics,
        history: historySlice,
        finalPopulation: sortedPop.map(ind => ({
            params: clampParams(arrayToParams(ind.genes.slice())),
            fitness: ind.fitness,
            metrics: ind.metrics,
            rawMetrics: ind.rawMetrics,
        })),
    };
}

// ---------------------------------------------------------------------------
// Synchronous GA runner (numWorkers=1)
// ---------------------------------------------------------------------------

/**
 * Synchronous GA runner. Backward-compatible — returns a plain object, not a Promise.
 * @private
 */
function runGASync(cfg) {
    const {
        populationSize, generations, eliteCount, tournamentSize,
        mutationRate, mutationSigma, crossoverRate,
        rewardFunction, trainingScenarios,
        scenariosPerGeneration, seedScenarios, seedParams,
        seedPerturbation, seedSigma,
        evalEvery, allocatorOptions,
        onGeneration, onInitialPopulation, onCheckpoint, onDone,
    } = cfg;

    const evalScenarios = seedScenarios ?? trainingScenarios;
    const sampleScenarios = (k) => {
        if (!k || k >= trainingScenarios.length) return trainingScenarios;
        return trainingScenarios.slice().sort(() => Math.random() - 0.5).slice(0, k);
    };

    let population = buildInitialPopulation(populationSize, seedParams, seedPerturbation, seedSigma);

    // Evaluate initial population on fixed eval scenarios
    for (const individual of population) {
        const r = evaluateIndividual(individual.genes, evalScenarios, rewardFunction, allocatorOptions);
        individual.fitness = r.fitness;
        individual.metrics = r.metrics;
        individual.rawMetrics = r.rawMetrics;
    }

    population.sort((a, b) => b.fitness - a.fitness);
    const initialBestFitness = population[0].fitness;
    const initialBestMetrics = population[0].metrics;

    if (onInitialPopulation) onInitialPopulation(population.slice());

    const history = [];
    const generationBests = [];

    for (let gen = 0; gen < generations; gen++) {
        population.sort((a, b) => b.fitness - a.fitness);
        const genScenarios = sampleScenarios(scenariosPerGeneration);
        const nextGen = [];

        for (let i = 0; i < eliteCount && i < population.length; i++) {
            const r = evaluateIndividual(population[i].genes, genScenarios, rewardFunction, allocatorOptions);
            nextGen.push({ genes: population[i].genes.slice(), fitness: r.fitness, metrics: r.metrics, rawMetrics: r.rawMetrics });
        }

        while (nextGen.length < populationSize) {
            const parentA = tournamentSelect(population, tournamentSize);
            let childGenes = Math.random() < crossoverRate
                ? uniformCrossover(parentA.genes, tournamentSelect(population, tournamentSize).genes)
                : parentA.genes.slice();
            childGenes = mutate(childGenes, mutationRate, mutationSigma);
            const r = evaluateIndividual(childGenes, genScenarios, rewardFunction, allocatorOptions);
            nextGen.push({ genes: childGenes, fitness: r.fitness, metrics: r.metrics, rawMetrics: r.rawMetrics });
        }

        population = nextGen;
        population.sort((a, b) => b.fitness - a.fitness);
        const best = population[0];
        history.push({ generation: gen, fitness: best.fitness, metrics: best.metrics, rawMetrics: best.rawMetrics });
        generationBests.push(best.genes.slice());

        if (onGeneration) {
            onGeneration(gen, {
                fitness: best.fitness,
                metrics: best.metrics,
                rawMetrics: best.rawMetrics,
                params: clampParams(arrayToParams(best.genes.slice())),
            });
        }

        // Periodic checkpoint: run tournament on evalScenarios and call onCheckpoint
        if (evalEvery > 0 && (gen + 1) % evalEvery === 0 && onCheckpoint) {
            const cpEvalResults = generationBests.map(genes =>
                evaluateIndividual(genes, evalScenarios, rewardFunction, allocatorOptions)
            );
            const checkpoint = buildCheckpointResult(
                generationBests, cpEvalResults, population,
                initialBestFitness, initialBestMetrics, history.slice(), gen
            );
            onCheckpoint(checkpoint, gen);
        }
    }

    // Final tournament: re-evaluate per-gen bests on fixed eval scenarios
    let tournamentWinner = null;
    let tournamentWinnerFitness = -Infinity;
    for (const genes of generationBests) {
        const r = evaluateIndividual(genes, evalScenarios, rewardFunction, allocatorOptions);
        if (r.fitness > tournamentWinnerFitness) {
            tournamentWinnerFitness = r.fitness;
            tournamentWinner = { genes, fitness: r.fitness, metrics: r.metrics, rawMetrics: r.rawMetrics };
        }
    }

    population.sort((a, b) => b.fitness - a.fitness);
    const bestParams = clampParams(arrayToParams(tournamentWinner.genes.slice()));

    const result = {
        bestParams,
        bestFitness: tournamentWinner.fitness,
        bestMetrics: tournamentWinner.metrics,
        bestRawMetrics: tournamentWinner.rawMetrics,
        initialBestFitness,
        initialBestMetrics,
        history,
        finalPopulation: population.map(ind => ({
            params: clampParams(arrayToParams(ind.genes.slice())),
            fitness: ind.fitness,
            metrics: ind.metrics,
            rawMetrics: ind.rawMetrics,
        })),
    };

    if (onDone) onDone(result);
    return result;
}

// ---------------------------------------------------------------------------
// Async (parallel) GA runner (numWorkers > 1)
// ---------------------------------------------------------------------------

/**
 * Async GA runner using worker_threads for parallel population evaluation.
 * Returns a Promise<result>.
 * @private
 */
async function runGAAsync(cfg, numWorkers) {
    const {
        populationSize, generations, eliteCount, tournamentSize,
        mutationRate, mutationSigma, crossoverRate,
        rewardFunction, trainingScenarios,
        scenariosPerGeneration, seedScenarios, seedParams,
        seedPerturbation, seedSigma,
        evalEvery, allocatorOptions,
        onGeneration, onInitialPopulation, onCheckpoint, onDone,
    } = cfg;

    const evalScenarios = seedScenarios ?? trainingScenarios;
    const sampleScenarios = (k) => {
        if (!k || k >= trainingScenarios.length) return trainingScenarios;
        return trainingScenarios.slice().sort(() => Math.random() - 0.5).slice(0, k);
    };

    let population = buildInitialPopulation(populationSize, seedParams, seedPerturbation, seedSigma);

    // ── Initial population evaluation (parallel) ───────────────────────────
    const initResults = await evaluatePopulationParallel(population, evalScenarios, rewardFunction, numWorkers, allocatorOptions);
    for (let i = 0; i < population.length; i++) {
        population[i].fitness = initResults[i].fitness;
        population[i].metrics = initResults[i].metrics;
        population[i].rawMetrics = initResults[i].rawMetrics;
    }

    population.sort((a, b) => b.fitness - a.fitness);
    const initialBestFitness = population[0].fitness;
    const initialBestMetrics = population[0].metrics;

    if (onInitialPopulation) onInitialPopulation(population.slice());

    const history = [];
    const generationBests = [];

    for (let gen = 0; gen < generations; gen++) {
        population.sort((a, b) => b.fitness - a.fitness);
        const genScenarios = sampleScenarios(scenariosPerGeneration);

        // Build unevaluated next generation (elites + offspring)
        const nextGenGenes = [];

        for (let i = 0; i < eliteCount && i < population.length; i++) {
            nextGenGenes.push(population[i].genes.slice());
        }

        while (nextGenGenes.length < populationSize) {
            const parentA = tournamentSelect(population, tournamentSize);
            let childGenes = Math.random() < crossoverRate
                ? uniformCrossover(parentA.genes, tournamentSelect(population, tournamentSize).genes)
                : parentA.genes.slice();
            nextGenGenes.push(mutate(childGenes, mutationRate, mutationSigma));
        }

        // Evaluate all individuals in this generation in parallel
        const unevaluated = nextGenGenes.map(genes => ({ genes }));
        const genResults = await evaluatePopulationParallel(unevaluated, genScenarios, rewardFunction, numWorkers, allocatorOptions);

        population = nextGenGenes.map((genes, i) => ({
            genes,
            fitness: genResults[i].fitness,
            metrics: genResults[i].metrics,
            rawMetrics: genResults[i].rawMetrics,
        }));

        population.sort((a, b) => b.fitness - a.fitness);
        const best = population[0];
        history.push({ generation: gen, fitness: best.fitness, metrics: best.metrics, rawMetrics: best.rawMetrics });
        generationBests.push(best.genes.slice());

        if (onGeneration) {
            onGeneration(gen, {
                fitness: best.fitness,
                metrics: best.metrics,
                rawMetrics: best.rawMetrics,
                params: clampParams(arrayToParams(best.genes.slice())),
            });
        }

        // Periodic checkpoint: run tournament on evalScenarios (parallel) and call onCheckpoint
        if (evalEvery > 0 && (gen + 1) % evalEvery === 0 && onCheckpoint) {
            const candidates = generationBests.map(genes => ({ genes }));
            const cpEvalResults = await evaluatePopulationParallel(candidates, evalScenarios, rewardFunction, numWorkers, allocatorOptions);
            const checkpoint = buildCheckpointResult(
                generationBests, cpEvalResults, population,
                initialBestFitness, initialBestMetrics, history.slice(), gen
            );
            onCheckpoint(checkpoint, gen);
        }
    }

    // ── Final tournament (parallel) ────────────────────────────────────────
    const tournamentCandidates = generationBests.map(genes => ({ genes }));
    const tournamentResults = await evaluatePopulationParallel(
        tournamentCandidates, evalScenarios, rewardFunction, numWorkers, allocatorOptions
    );

    let tournamentWinner = null;
    let tournamentWinnerFitness = -Infinity;
    for (let i = 0; i < generationBests.length; i++) {
        const { fitness, metrics, rawMetrics } = tournamentResults[i];
        if (fitness > tournamentWinnerFitness) {
            tournamentWinnerFitness = fitness;
            tournamentWinner = { genes: generationBests[i], fitness, metrics, rawMetrics };
        }
    }

    population.sort((a, b) => b.fitness - a.fitness);
    const bestParams = clampParams(arrayToParams(tournamentWinner.genes.slice()));

    const result = {
        bestParams,
        bestFitness: tournamentWinner.fitness,
        bestMetrics: tournamentWinner.metrics,
        bestRawMetrics: tournamentWinner.rawMetrics,
        initialBestFitness,
        initialBestMetrics,
        history,
        finalPopulation: population.map(ind => ({
            params: clampParams(arrayToParams(ind.genes.slice())),
            fitness: ind.fitness,
            metrics: ind.metrics,
            rawMetrics: ind.rawMetrics,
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
