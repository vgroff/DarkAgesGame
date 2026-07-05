/**
 * ga_runner.test.js
 *
 * Runs the genetic algorithm and prints the best params found.
 * This is not a pass/fail test — it's a runner that uses Jest's
 * Babel transform to execute the GA in Node.js.
 *
 * Run with:
 *   export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh" && cd dark_ages && \
 *   npm test -- --testPathPattern="ga_runner" --watchAll=false --no-coverage --verbose 2>&1
 *
 * Flags (set via environment variables):
 *   GA_QUICK=1                    Use QUICK_TRAINING_SCENARIOS (2 scenarios) instead of all 24
 *   GA_REWARD=balanced            Reward function name (default: balanced)
 *   GA_GENERATIONS=50             Number of generations (default: 50)
 *   GA_POPULATION=20              Population size (default: 20)
 *   GA_SCENARIOS_PER_GEN=3        Randomly sample N scenarios per generation (default: all)
 *   GA_SEED_FILE=balanced_*.json  Load best params from a previous run to seed the population
 *
 * Results are saved to dark_ages/src/ai/ga_results/<reward>_<timestamp>.json
 */

import fs from 'fs';
import path from 'path';
import { runGA } from './geneticAlgorithm.js';
import { QUICK_TRAINING_SCENARIOS, TRAINING_SCENARIOS, SEED_TRAINING_SCENARIOS } from './trainingScenarios.js';

// jsdom doesn't implement URL.createObjectURL / revokeObjectURL — stub them
global.URL.createObjectURL = jest.fn(() => 'blob:mock');
global.URL.revokeObjectURL = jest.fn();

// Increase Jest timeout — GA can take a while
jest.setTimeout(10 * 60 * 1000); // 10 minutes

test('genetic algorithm finds good job allocation params', () => {
    const useQuick = process.env.GA_QUICK === '1';
    const maxScenarios = process.env.GA_SCENARIOS ? parseInt(process.env.GA_SCENARIOS) : null;
    let scenarios = useQuick ? QUICK_TRAINING_SCENARIOS : TRAINING_SCENARIOS;
    if (maxScenarios !== null) scenarios = scenarios.slice(0, maxScenarios);
    const rewardFunction = process.env.GA_REWARD || 'balanced';
    const generations = parseInt(process.env.GA_GENERATIONS || '50');
    const populationSize = parseInt(process.env.GA_POPULATION || '20');
    const scenariosPerGeneration = process.env.GA_SCENARIOS_PER_GEN
        ? parseInt(process.env.GA_SCENARIOS_PER_GEN)
        : null;

    // Load seed params from a previous run if GA_SEED_FILE is set
    let seedParams = null;
    if (process.env.GA_SEED_FILE) {
        const seedPath = path.join(__dirname, 'ga_results', process.env.GA_SEED_FILE);
        if (fs.existsSync(seedPath)) {
            const seedData = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
            // Use the best params from the seed file, plus top finalPopulation entries if available
            seedParams = [];
            if (seedData.bestParams) seedParams.push(seedData.bestParams);
            if (seedData.finalPopulation) {
                for (const ind of seedData.finalPopulation.slice(0, populationSize - 1)) {
                    if (ind.params) seedParams.push(ind.params);
                }
            }
        }
    }

    // Use process.stdout.write for real-time output — Jest buffers console.log until test end
    const print = (s) => process.stdout.write(s + '\n');

    print(`\nRunning GA:`);
    print(`  Scenarios:          ${scenarios.length}`);
    print(`  Seed scenarios:     ${SEED_TRAINING_SCENARIOS.length} (initial pop eval)`);
    print(`  Scenarios/gen:      ${scenariosPerGeneration ?? 'all'}`);
    print(`  Reward:             ${rewardFunction}`);
    print(`  Generations:        ${generations}`);
    print(`  Population:         ${populationSize}`);
    if (seedParams) print(`  Seeded from:        ${process.env.GA_SEED_FILE} (${seedParams.length} params)`);
    print('');
    print('  Gen  | fitness  | support  | health   | happiness | economic | research | military');
    print('  -----|----------|----------|----------|-----------|----------|----------|----------');

    const startTime = Date.now();

    const result = runGA({
        trainingScenarios: scenarios,
        rewardFunction,
        generations,
        populationSize,
        scenariosPerGeneration,
        seedScenarios: SEED_TRAINING_SCENARIOS,
        seedParams,
        onGeneration: (gen, best) => {
            const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
            const m = best.metrics || {};
            const f = (v, d=4) => (v ?? 0).toFixed(d);
            process.stdout.write(
                `  ${String(gen).padStart(3)}  | ${f(best.fitness)} | ${f(m.support)} | ${f(m.health)} | ${f(m.happiness)}  | ${f(m.economic)} | ${f(m.research)} | ${f(m.military)}  (${elapsed}s)\n`
            );
        },
        onInitialPopulation: (pop) => {
            const fitnesses = pop.map(ind => ind.fitness).sort((a, b) => a - b);
            const min = fitnesses[0].toFixed(4);
            const max = fitnesses[fitnesses.length - 1].toFixed(4);
            const mean = (fitnesses.reduce((s, v) => s + v, 0) / fitnesses.length).toFixed(4);
            print(`  Initial population fitness: min=${min} mean=${mean} max=${max}`);
        },
    });

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    print(`\nDone in ${elapsed}s`);
    print(`Best fitness: ${result.bestFitness.toFixed(6)}  (winner of per-gen best tournament on ${SEED_TRAINING_SCENARIOS.length} seed scenarios)`);

    if (result.bestMetrics) {
        const m = result.bestMetrics;
        print('\nBest metrics (avg across scenarios):');
        print(`  support:   ${m.support.toFixed(4)}`);
        print(`  health:    ${m.health.toFixed(4)}`);
        print(`  happiness: ${m.happiness.toFixed(4)}`);
        print(`  economic:  ${m.economic.toFixed(4)}`);
        print(`  research:  ${m.research.toFixed(4)}`);
        print(`  military:  ${m.military.toFixed(4)}`);
    }

    print('\nBest params (idealProductionPerCapita):');
    for (const [k, v] of Object.entries(result.bestParams.idealProductionPerCapita)) {
        print(`  ${k.padEnd(20)}: ${v.toFixed(4)}`);
    }
    print('\nBest params (resourceImportance):');
    for (const [k, v] of Object.entries(result.bestParams.resourceImportance)) {
        print(`  ${k.padEnd(20)}: ${v.toFixed(4)}`);
    }

    // Fitness history summary
    const firstFitness = result.history[0]?.fitness ?? 0;
    const lastFitness = result.history[result.history.length - 1]?.fitness ?? 0;
    print(`\nFitness improvement: ${firstFitness.toFixed(6)} → ${lastFitness.toFixed(6)}`);

    // Save results to file
    const resultsDir = path.join(__dirname, 'ga_results');
    if (!fs.existsSync(resultsDir)) fs.mkdirSync(resultsDir, { recursive: true });

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `${rewardFunction}_${timestamp}.json`;
    const filepath = path.join(resultsDir, filename);

    const saveData = {
        meta: {
            rewardFunction,
            scenarios: scenarios.length,
            generations,
            populationSize,
            elapsedSeconds: parseFloat(elapsed),
            timestamp: new Date().toISOString(),
            seededFrom: process.env.GA_SEED_FILE || null,
        },
        bestFitness: result.bestFitness,
        bestMetrics: result.bestMetrics,
        bestParams: result.bestParams,
        history: result.history,
        finalPopulation: result.finalPopulation,
    };

    fs.writeFileSync(filepath, JSON.stringify(saveData, null, 2));
    print(`\nResults saved to: src/ai/ga_results/${filename}`);

    // Soft assertion: GA should produce a finite score
    expect(isFinite(result.bestFitness)).toBe(true);
    expect(result.bestFitness).toBeGreaterThan(-Infinity);
});
