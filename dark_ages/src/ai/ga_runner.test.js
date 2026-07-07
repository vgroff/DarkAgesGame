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
 *   GA_WORKERS=N                  Number of parallel worker threads (default: cpu count; 1 = sync)
 *   GA_SEED_FILE=balanced_*.json  Load best params from a specific previous run to seed the population
 *   GA_SEED_LATEST=1              Automatically seed from the most recent result file for this reward fn
 *   GA_SEED_ALL=1                 Seed from bestParams of ALL previous result files for this reward fn
 *   GA_SEED_PERTURBATION=1.0      Probability [0,1] that each loaded seed (slots 1+) is perturbed (default: 1.0)
 *   GA_SEED_SIGMA=0.1             Gaussian sigma as fraction of gene value when perturbing seeds (default: 0.1)
 *   GA_EVAL_EVERY=N               Every N generations, run the full tournament on seed scenarios and overwrite
 *                                 the checkpoint file (<reward>_checkpoint_<timestamp>.json). Default: 0 (disabled).
 *                                 Enables safe overnight runs — interrupt any time without losing progress.
 *   GA_COST_ALLOC=1               Enable cost-adjusted allocator.
 *                                 Uses actual settlement building productivity for cost calculation.
 *   GA_COST_ALLOC_MODE=cost|delta Mode: 'cost' (default) = top resource by score, cheapest building;
 *                                 'delta' = top-N resources, best |Δscore|/(1+cost) across candidates
 *   GA_COST_ALLOC_TOP_N=3         Number of top-scoring resources in delta mode (default: 3)
 *
 * Results are saved to dark_ages/src/ai/ga_results/<reward>_final_<timestamp>.json
 * Checkpoints (if GA_EVAL_EVERY>0) saved to dark_ages/src/ai/ga_results/<reward>_checkpoint_<timestamp>.json
 *   (overwritten each checkpoint — one file per run, always contains the latest state)
 */

import fs from 'fs';
import path from 'path';
import { runGA } from './geneticAlgorithm.js';
import { QUICK_TRAINING_SCENARIOS, TRAINING_SCENARIOS, SEED_TRAINING_SCENARIOS } from './trainingScenarios.js';
import { DEFAULT_AI_PARAMS } from './aiParams.js';
import { getJobAllocation } from './headlessRunner.js';

// jsdom doesn't implement URL.createObjectURL / revokeObjectURL — stub them
global.URL.createObjectURL = jest.fn(() => 'blob:mock');
global.URL.revokeObjectURL = jest.fn();

// Suppress console.error in this test — the game emits non-fatal modifier subscription
// errors (source-map-support stack overflow) that flood the output but don't affect results.
const originalConsoleError = console.error;
beforeAll(() => { console.error = () => {}; });
afterAll(() => { console.error = originalConsoleError; });

// Increase Jest timeout — GA can run for hours overnight
jest.setTimeout(24 * 60 * 60 * 1000); // 24 hours

test('genetic algorithm finds good job allocation params', async () => {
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
    const seedPerturbation = process.env.GA_SEED_PERTURBATION !== undefined
        ? parseFloat(process.env.GA_SEED_PERTURBATION)
        : 1.0;
    const seedSigma = process.env.GA_SEED_SIGMA !== undefined
        ? parseFloat(process.env.GA_SEED_SIGMA)
        : 0.1;
    const evalEvery = process.env.GA_EVAL_EVERY
        ? parseInt(process.env.GA_EVAL_EVERY)
        : 0;
    const useCostAdjustedAllocation = process.env.GA_COST_ALLOC === '1';
    const costAdjustedMode = process.env.GA_COST_ALLOC_MODE || 'cost';
    const costAdjustedTopN = process.env.GA_COST_ALLOC_TOP_N
        ? parseInt(process.env.GA_COST_ALLOC_TOP_N)
        : 3;

    // Load seed entries { params, fitness } from previous runs based on flags.
    // DEFAULT_AI_PARAMS is always included as a seed (slot 0, unperturbed).
    // When more seeds exist than population slots, weighted-random sampling is used
    // (fitness-weighted, min-max normalised to [0,1]; backward-compat fallback = 0.0).
    let seedEntries = []; // { params, fitness }[]
    let seedFilename = null;
    const resultsDir = path.join(__dirname, 'ga_results');
    const allResultFiles = fs.existsSync(resultsDir)
        ? fs.readdirSync(resultsDir)
            .filter(f => f.startsWith(rewardFunction + '_') && f.endsWith('.json'))
            .sort()
        : [];

    const FALLBACK_FITNESS = 0.0; // used when bestFitness not stored in file

    if (process.env.GA_SEED_ALL === '1') {
        for (const file of allResultFiles) {
            try {
                const data = JSON.parse(fs.readFileSync(path.join(resultsDir, file), 'utf8'));
                if (data.bestParams) {
                    seedEntries.push({ params: data.bestParams, fitness: data.bestFitness ?? FALLBACK_FITNESS });
                }
            } catch (_) { /* skip corrupt files */ }
        }
        seedFilename = `all ${allResultFiles.length} result files`;
    } else {
        const singleFile = process.env.GA_SEED_FILE
            || (process.env.GA_SEED_LATEST === '1' && allResultFiles.length > 0
                ? allResultFiles[allResultFiles.length - 1]
                : null);
        if (singleFile) {
            const seedPath = path.join(resultsDir, singleFile);
            if (fs.existsSync(seedPath)) {
                const seedData = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
                if (seedData.bestParams) {
                    seedEntries.push({ params: seedData.bestParams, fitness: seedData.bestFitness ?? FALLBACK_FITNESS });
                }
                if (seedData.finalPopulation) {
                    for (const ind of seedData.finalPopulation.slice(0, populationSize - 1)) {
                        if (ind.params) seedEntries.push({ params: ind.params, fitness: ind.fitness ?? FALLBACK_FITNESS });
                    }
                }
                seedFilename = singleFile;
            }
        }
    }

    // Weighted-random sample: select up to (populationSize - 1) entries from seedEntries.
    // Slot 0 is always reserved for DEFAULT_AI_PARAMS (unperturbed).
    // Sampling is fitness-weighted (min-max normalised), so better past results are more likely to be chosen.
    let seedParams = null;
    if (seedEntries.length > 0) {
        const slots = populationSize - 1; // slot 0 = DEFAULT_AI_PARAMS
        let chosen;
        if (seedEntries.length <= slots) {
            chosen = seedEntries.map(e => e.params);
        } else {
            // Min-max normalise fitnesses to [0.1, 1.0] (floor at 0.1 so all have some chance)
            const fitnesses = seedEntries.map(e => e.fitness);
            const minF = Math.min(...fitnesses);
            const maxF = Math.max(...fitnesses);
            const range = maxF - minF || 1;
            const weights = fitnesses.map(f => 0.1 + 0.9 * (f - minF) / range);
            const totalWeight = weights.reduce((s, w) => s + w, 0);

            // Weighted sampling without replacement
            const remaining = seedEntries.map((e, i) => ({ params: e.params, weight: weights[i] }));
            chosen = [];
            for (let i = 0; i < slots && remaining.length > 0; i++) {
                let r = Math.random() * remaining.reduce((s, e) => s + e.weight, 0);
                let idx = 0;
                while (idx < remaining.length - 1 && r > remaining[idx].weight) {
                    r -= remaining[idx].weight;
                    idx++;
                }
                chosen.push(remaining[idx].params);
                remaining.splice(idx, 1);
            }
        }
        // Always prepend DEFAULT_AI_PARAMS as slot 0
        seedParams = [DEFAULT_AI_PARAMS, ...chosen];
    } else {
        // No seed files — still seed slot 0 with DEFAULT_AI_PARAMS
        seedParams = [DEFAULT_AI_PARAMS];
    }

    // Use process.stdout.write for real-time output — Jest buffers console.log until test end
    const print = (s) => process.stdout.write(s + '\n');

    // Resolve effective worker count for display (mirrors logic in runGA)
    const envWorkers = process.env.GA_WORKERS !== undefined ? parseInt(process.env.GA_WORKERS) : null;
    const os = require('os');
    const effectiveWorkers = envWorkers !== null ? envWorkers : os.cpus().length;

    print(`\nRunning GA:`);
    print(`  Scenarios:          ${scenarios.length}`);
    print(`  Seed scenarios:     ${SEED_TRAINING_SCENARIOS.length} (initial pop eval)`);
    print(`  Scenarios/gen:      ${scenariosPerGeneration ?? 'all'}`);
    print(`  Reward:             ${rewardFunction}`);
    print(`  Generations:        ${generations}`);
    print(`  Population:         ${populationSize}`);
    print(`  Workers:            ${effectiveWorkers === 1 ? '1 (synchronous)' : effectiveWorkers + ' (parallel)'}`);
    print(`  Seeds:              ${seedParams.length} (slot 0 = DEFAULT_AI_PARAMS${seedFilename ? `, rest from ${seedFilename}` : ''})`);
    print(`  Seed perturbation:  ${(seedPerturbation * 100).toFixed(0)}% chance per seed, sigma=${seedSigma}`);
    print(`  Checkpoints:        ${evalEvery > 0 ? `every ${evalEvery} generation${evalEvery === 1 ? '' : 's'}` : 'disabled (GA_EVAL_EVERY not set)'}`);
    print(`  Allocator:          ${useCostAdjustedAllocation ? `cost-adjusted mode=${costAdjustedMode}${costAdjustedMode === 'delta' ? ` (top ${costAdjustedTopN})` : ''}` : 'standard'}`);
    print('');
    print('  Gen  | fit    | supp   | hlth   | happ   | econ   | res    | mil');
    print('       |        | sup    | hlt    | hap    |        | r/cap  | a/cap');
    print('  -----|--------|--------|--------|--------|--------|--------|------');

    const startTime = Date.now();

    // Save helper — writes a result object to a file.
    // Skipped when GA_QUICK=1 (quick runs are for debugging, not archiving).
    const runTimestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const saveResult = useQuick ? null : (data, label) => {
        if (!fs.existsSync(resultsDir)) fs.mkdirSync(resultsDir, { recursive: true });
        const fname = `${rewardFunction}_${label}_${runTimestamp}.json`;
        const fpath = path.join(resultsDir, fname);
        fs.writeFileSync(fpath, JSON.stringify(data, null, 2));
        return fname;
    };

    // Inject allocator mode into all seed params so the GA evaluates with the right mode
    const effectiveSeedParams = useCostAdjustedAllocation
        ? seedParams.map(p => ({ ...p, useCostAdjustedAllocation: true, costAdjustedTopN }))
        : seedParams;

    const allocatorOptions = useCostAdjustedAllocation
        ? { useCostAdjustedAllocation: true, costAdjustedMode, costAdjustedTopN }
        : null;

    const result = await runGA({
        trainingScenarios: scenarios,
        rewardFunction,
        generations,
        populationSize,
        scenariosPerGeneration,
        seedScenarios: SEED_TRAINING_SCENARIOS,
        seedParams: effectiveSeedParams,
        seedPerturbation,
        seedSigma,
        evalEvery,
        allocatorOptions,
        onGeneration: (gen, best) => {
            const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
            const m = best.metrics || {};
            const r = best.rawMetrics || {};
            // 6 chars wide for all columns (3 d.p.)
            const f3 = (v) => (v ?? 0).toFixed(3).padStart(6);
            // Row 1: reward function scores
            process.stdout.write(
                `  ${String(gen).padStart(3)}  | ${f3(best.fitness)} | ${f3(m.support)} | ${f3(m.health)} | ${f3(m.happiness)} | ${f3(m.economic)} | ${f3(m.research)} | ${f3(m.military)}  (${elapsed}s)\n`
            );
            // Row 2: raw settlement values aligned under row 1 columns
            // fit=blank, supp→sup, hlth→hlt, happ→hap, econ=blank, res→r/cap, mil→a/cap
            process.stdout.write(
                `       |        | ${f3(r.support)} | ${f3(r.health)} | ${f3(r.happiness)} |        | ${f3(r.researchPerCapita)} | ${f3(r.armyStrengthPerCap)}\n`
            );
        },
        onInitialPopulation: (pop) => {
            const fitnesses = pop.map(ind => ind.fitness).sort((a, b) => a - b);
            const minF = fitnesses[0].toFixed(4);
            const maxF = fitnesses[fitnesses.length - 1].toFixed(4);
            const mean = (fitnesses.reduce((s, v) => s + v, 0) / fitnesses.length).toFixed(4);
            print(`  Initial population fitness: min=${minF} mean=${mean} max=${maxF}`);
        },
        onCheckpoint: saveResult ? (checkpoint, gen) => {
            const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
            // Overwrite the same checkpoint file each time — one file per run
            const cpJobAllocations = SEED_TRAINING_SCENARIOS.map(s => getJobAllocation(checkpoint.bestParams, s));
            const checkpointData = {
                meta: {
                    rewardFunction,
                    scenarios: scenarios.length,
                    generations,
                    populationSize,
                    checkpointGeneration: gen,
                    elapsedSeconds: parseFloat(elapsed),
                    timestamp: new Date().toISOString(),
                    seededFrom: process.env.GA_SEED_FILE || null,
                },
                bestFitness: checkpoint.bestFitness,
                bestMetrics: checkpoint.bestMetrics,
                bestRawMetrics: checkpoint.bestRawMetrics,
                bestParams: checkpoint.bestParams,
                jobAllocations: cpJobAllocations,
                history: checkpoint.history,
                finalPopulation: checkpoint.finalPopulation,
            };
            const fname = saveResult(checkpointData, 'checkpoint');
            print(`  [checkpoint gen ${gen}] fitness=${checkpoint.bestFitness.toFixed(6)}  saved → src/ai/ga_results/${fname}  (${elapsed}s)`);
        } : null,
    });

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    print(`\nDone in ${elapsed}s`);
    print(`Best fitness: ${result.bestFitness.toFixed(6)}  (winner of per-gen best tournament on ${SEED_TRAINING_SCENARIOS.length} seed scenarios)`);

    if (result.bestMetrics) {
        const m = result.bestMetrics;
        print('\nBest reward scores (avg across scenarios):');
        print(`  support:   ${m.support.toFixed(4)}`);
        print(`  health:    ${m.health.toFixed(4)}`);
        print(`  happiness: ${m.happiness.toFixed(4)}`);
        print(`  economic:  ${m.economic.toFixed(4)}`);
        print(`  research:  ${m.research.toFixed(4)}`);
        print(`  military:  ${m.military.toFixed(4)}`);
    }

    if (result.bestRawMetrics) {
        const r = result.bestRawMetrics;
        print('\nBest raw settlement values (avg across scenarios):');
        print(`  support:            ${(r.support * 100).toFixed(1)}%`);
        print(`  health:             ${(r.health * 100).toFixed(1)}%`);
        print(`  happiness:          ${(r.happiness * 100).toFixed(1)}%`);
        print(`  research/capita:    ${r.researchPerCapita.toFixed(4)}`);
        print(`  army strength/cap:  ${r.armyStrengthPerCap.toFixed(4)}`);
    }

    print('\nBest params (idealProductionPerCapita):');
    for (const [k, v] of Object.entries(result.bestParams.idealProductionPerCapita)) {
        print(`  ${k.padEnd(20)}: ${v.toFixed(4)}`);
    }
    print('\nBest params (resourceImportance):');
    for (const [k, v] of Object.entries(result.bestParams.resourceImportance)) {
        print(`  ${k.padEnd(20)}: ${v.toFixed(4)}`);
    }

    // Job allocation: run best params on each seed scenario and show worker assignments
    const jobAllocations = SEED_TRAINING_SCENARIOS.map(s => getJobAllocation(result.bestParams, s));
    print('\nJob allocation (best params on each seed scenario):');
    for (const alloc of jobAllocations) {
        const f3 = (v) => (v ?? 0).toFixed(3);
        print(`\n  Scenario: ${alloc.scenarioId}  (${alloc.totalWorkers} workers)  fitness=${f3(alloc.fitness)}  support=${f3(alloc.metrics?.support)}`);
        print(`  ${'Building'.padEnd(22)} ${'Workers'.padStart(7)} / ${'Jobs'.padStart(4)}  Resource`);
        for (const b of alloc.buildings) {
            if (b.workers === 0) continue;
            print(`  ${b.name.padEnd(22)} ${String(b.workers).padStart(7)} / ${String(b.totalJobs).padStart(4)}  ${b.outputResource}`);
        }
    }

    // Fitness improvement: compare initial best vs tournament winner, both on same seed scenarios
    if (result.initialBestFitness != null) {
        const initF = result.initialBestFitness;
        const finalF = result.bestFitness;
        const delta = finalF - initF;
        const sign = delta >= 0 ? '+' : '';
        const tag = delta > 0.001 ? '✓ IMPROVED' : delta < -0.001 ? '✗ REGRESSED' : '~ NO CHANGE';
        print(`\nFitness (seed scenarios): initial best=${initF.toFixed(6)} → tournament winner=${finalF.toFixed(6)}  ${sign}${delta.toFixed(6)}  ${tag}`);
    }

    // Save final results to file (skipped when GA_QUICK=1)
    if (saveResult) {
        const finalData = {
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
            bestRawMetrics: result.bestRawMetrics,
            bestParams: result.bestParams,
            jobAllocations,
            history: result.history,
            finalPopulation: result.finalPopulation,
        };
        const finalFilename = saveResult(finalData, 'final');
        print(`\nResults saved to: src/ai/ga_results/${finalFilename}`);
    } else {
        print(`\n(GA_QUICK=1 — results not saved)`);
    }

    // Soft assertion: GA should produce a finite score
    expect(isFinite(result.bestFitness)).toBe(true);
    expect(result.bestFitness).toBeGreaterThan(-Infinity);
});
