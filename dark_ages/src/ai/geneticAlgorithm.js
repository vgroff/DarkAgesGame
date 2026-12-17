/**
 * geneticAlgorithm.js
 *
 * Tunes the parameters of the job allocator. An individual is a flat array of numbers ("genes", see
 * paramsToArray). Each generation keeps the best few individuals, and fills the rest with children of good
 * ones: a random mix of two parents' genes, with some random changes.
 *
 * If each generation is scored on a random sample of the scenarios, scores of different generations can't be
 * compared. So the best individual of every generation is also scored on all scenarios, and the winner of
 * that (or of the individuals we started with) is the result.
 */

import { DEFAULT_AI_PARAMS, paramsToArray, arrayToParams } from './aiParams.js';
import { EvaluationPool } from './evaluationPool.js';
import { pickRandom, shuffle } from './random.js';
import { DEFAULT_REWARD_FUNCTION } from './rewardFunctions.js';
import { TRAINING_SCENARIOS } from './trainingScenarios.js';

const DEFAULT_OPTIONS = {
    populationSize: 20,
    generations: 50,
    eliteCount: 3,                // The best few survive unchanged
    tournamentSize: 4,            // A parent is the best of this many random individuals
    crossoverRate: 0.7,           // Chance that a child has two parents instead of one
    mutationRate: 0.15,           // Chance for each gene to change
    mutationSigma: 0.15,          // Size of a change, as a fraction of the gene's value
    rewardName: DEFAULT_REWARD_FUNCTION,
    scenarios: TRAINING_SCENARIOS,
    scenariosPerGeneration: null, // Score each generation on a random sample of the scenarios (null = all)
    seedParams: [],               // Params to start from, next to DEFAULT_AI_PARAMS
    seedPerturbation: 1,          // Chance that a seed is changed a bit
    seedSigma: 0.1,               // Size of that change, like mutationSigma
    allocator: 'standard',        // See jobAllocator.js
    numWorkers: 1,
    random: Math.random,
    checkpointEvery: 0,           // Call onCheckpoint every this many generations (0 = never)
    onGeneration: () => {},       // (generation, best individual of that generation)
    onCheckpoint: () => {},       // (the result so far)
};

/**
 * @param {object} options - see DEFAULT_OPTIONS
 * @returns {Promise<object>} { bestParams, bestFitness, bestMetrics, bestRawMetrics, initialBestFitness, history,
 *   finalPopulation }. Both best fitnesses are on all scenarios, those in history on that generation's sample.
 */
export async function runGA(options = {}) {
    const cfg = { ...DEFAULT_OPTIONS, ...options };
    const pool = new EvaluationPool(cfg.numWorkers);

    /** Adds fitness, metrics and rawMetrics to each individual, and puts the best first */
    async function score(genesList, scenarios) {
        const paramsList = genesList.map(genes => ({ ...arrayToParams(genes), allocator: cfg.allocator }));
        const results = await pool.evaluate(paramsList, scenarios, cfg.rewardName);
        return results.map((result, i) => ({ genes: genesList[i], ...result })).sort((a, b) => b.fitness - a.fitness);
    }

    try {
        let population = await score(createInitialPopulation(cfg), cfg.scenarios);
        const initialBest = population[0];
        let winner = initialBest;
        const history = [];

        const getResult = () => ({
            bestParams: arrayToParams(winner.genes),
            bestFitness: winner.fitness,
            bestMetrics: winner.metrics,
            bestRawMetrics: winner.rawMetrics,
            initialBestFitness: initialBest.fitness,
            history: [...history],
            finalPopulation: population.map(({ genes, ...scores }) => ({ params: arrayToParams(genes), ...scores })),
        });

        for (let generation = 0; generation < cfg.generations; generation++) {
            const sampleSize = cfg.scenariosPerGeneration ?? cfg.scenarios.length;
            const scenarios = shuffle(cfg.scenarios, cfg.random).slice(0, sampleSize);
            population = await score(createNextGeneration(population, cfg), scenarios);

            const best = population[0];
            const { genes, ...scores } = best;
            history.push({ generation, ...scores });
            cfg.onGeneration(generation, best);

            const [bestOnAll] = scenarios.length === cfg.scenarios.length ? [best] : await score([genes], cfg.scenarios);
            if (bestOnAll.fitness > winner.fitness) winner = bestOnAll;
            if (cfg.checkpointEvery > 0 && (generation + 1) % cfg.checkpointEvery === 0) {
                cfg.onCheckpoint(getResult());
            }
        }
        return getResult();
    } finally {
        await pool.close();
    }
}

/** DEFAULT_AI_PARAMS, then the seeds, then children of the seeds (or of DEFAULT_AI_PARAMS, with larger changes) */
function createInitialPopulation({ populationSize, seedParams, seedPerturbation, seedSigma, random }) {
    const defaultGenes = paramsToArray(DEFAULT_AI_PARAMS);
    const seeds = seedParams.map(paramsToArray);
    const population = [
        defaultGenes,
        ...seeds.map(genes => random() < seedPerturbation ? mutate(genes, 1, seedSigma, random) : genes),
    ].slice(0, populationSize);
    while (population.length < populationSize) {
        population.push(seeds.length > 0
            ? mutate(crossover(pickRandom(seeds, random), pickRandom(seeds, random), random), 1, seedSigma, random)
            : mutate(defaultGenes, 1, 0.5, random));
    }
    return population;
}

/** @param {object[]} population - best first */
function createNextGeneration(population, cfg) {
    const { random } = cfg;
    const selectParent = () => Array.from({ length: cfg.tournamentSize }, () => pickRandom(population, random))
        .reduce((best, individual) => individual.fitness > best.fitness ? individual : best)
        .genes;
    const genesList = population.slice(0, cfg.eliteCount).map(individual => individual.genes);
    while (genesList.length < cfg.populationSize) {
        const parent = selectParent();
        const child = random() < cfg.crossoverRate ? crossover(parent, selectParent(), random) : parent;
        genesList.push(mutate(child, cfg.mutationRate, cfg.mutationSigma, random));
    }
    return genesList;
}

function crossover(genesA, genesB, random) {
    return genesA.map((gene, i) => random() < 0.5 ? gene : genesB[i]);
}

/** Changes each gene with probability `rate`, by a random amount that is proportional to its value */
function mutate(genes, rate, sigma, random) {
    return genes.map(gene => random() < rate ? gene * (1 + sigma * gaussian(random)) : gene);
}

/** Standard normal (Box-Muller) */
function gaussian(random) {
    return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}
