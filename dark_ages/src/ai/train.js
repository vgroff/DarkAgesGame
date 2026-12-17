/** Trains the parameters of the job allocator. See USAGE, or src/ai/knowledge.md. */

import { formatTable, readOptions } from './commandLine.js';
import { runGA } from './geneticAlgorithm.js';
import { evaluateScenario } from './headlessRunner.js';
import { seededRandom } from './random.js';
import { getTimestamp, loadResults, saveResult } from './resultFiles.js';
import { QUICK_TRAINING_SCENARIOS, TRAINING_SCENARIOS } from './trainingScenarios.js';

const USAGE = `Train the settlement AI. From dark_ages/: npm run ai:train -- [options]

  --reward balanced           What to maximise, see rewardFunctions.js
  --generations 50
  --population 20
  --sample 0                  Score each generation on this many random scenarios (0 = all)
  --workers 2                 Processor cores to use. Each needs a few hundred MB
  --allocator standard        standard, cost or delta, see jobAllocator.js
  --start-from <which>        Start from earlier results too: latest, all, or the name of a file in ga_results/
  --seed-perturbation 1       Chance that such a start is changed a bit
  --seed-sigma 0.1            Size of that change
  --checkpoint-every 10       Save every this many generations, so you can stop at any time (0 = never)
  --random-seed 0             Same seed, same run (0 = different every time)
  --quick                     Only 2 scenarios, and nothing is saved`;

const options = readOptions(USAGE, {
    'reward': 'balanced',
    'generations': 50,
    'population': 20,
    'sample': 0,
    'workers': 2,
    'allocator': 'standard',
    'start-from': '',
    'seed-perturbation': 1,
    'seed-sigma': 0.1,
    'checkpoint-every': 10,
    'random-seed': 0,
    'quick': false,
});

/** The best params of earlier results, and the rest of the population if it's only one file. Best first. */
function getSeedParams() {
    if (!options['start-from']) return [];
    const results = loadResults(options['start-from'], options.reward);
    const individuals = results.map(result => ({ params: result.bestParams, fitness: result.bestFitness }));
    if (results.length === 1) individuals.push(...results[0].finalPopulation);
    return individuals.sort((a, b) => b.fitness - a.fitness).map(individual => individual.params);
}

async function train() {
    const scenarios = options.quick ? QUICK_TRAINING_SCENARIOS : TRAINING_SCENARIOS;
    const startTime = Date.now();
    const timestamp = getTimestamp();
    const getSeconds = () => Math.round((Date.now() - startTime) / 1000);

    function save(result, label) {
        if (options.quick) return;
        const file = saveResult(`${options.reward}_${label}_${timestamp}.json`, {
            options,
            seconds: getSeconds(),
            ...result,
            scenarios: scenarios.map(scenario =>
                evaluateScenario({ ...result.bestParams, allocator: options.allocator }, scenario, options.reward)),
        });
        console.log(`Saved ${file}`);
    }

    console.log(`Training on ${scenarios.length} scenarios`, options);
    console.log('"fitness" to "military" are rewards, "raw" ones are the values in the game');
    const result = await runGA({
        rewardName: options.reward,
        generations: options.generations,
        populationSize: options.population,
        scenarios,
        scenariosPerGeneration: options.sample || null,
        seedParams: getSeedParams(),
        seedPerturbation: options['seed-perturbation'],
        seedSigma: options['seed-sigma'],
        allocator: options.allocator,
        numWorkers: options.workers,
        random: options['random-seed'] ? seededRandom(options['random-seed']) : Math.random,
        checkpointEvery: options['checkpoint-every'],
        onGeneration: (generation, best) => {
            const format = values => Object.entries(values).map(([name, value]) => `${name} ${value.toFixed(3)}`).join('  ');
            console.log(`${String(generation).padStart(4)}  ${format({ fitness: best.fitness, ...best.metrics })}  (${getSeconds()}s)`);
            console.log(`      raw: ${format(best.rawMetrics)}`);
        },
        onCheckpoint: checkpoint => save(checkpoint, 'checkpoint'),
    });

    console.log(`\nDone in ${getSeconds()}s. Average over all ${scenarios.length} scenarios:`);
    console.log(`best at the start ${result.initialBestFitness.toFixed(4)}, best now ${result.bestFitness.toFixed(4)}\n`);
    console.log(formatTable([
        ['resource', 'ideal production', 'importance'],
        ...Object.keys(result.bestParams.resourceImportance).map(name =>
            [name, result.bestParams.idealProductionPerCapita[name], result.bestParams.resourceImportance[name]]),
    ]));
    save(result, 'final');
}

train().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
