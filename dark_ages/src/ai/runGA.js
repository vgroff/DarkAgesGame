/**
 * runGA.js — entry point for running the genetic algorithm from Node.js.
 *
 * Run from dark_ages/ with:
 *   node --experimental-vm-modules src/ai/runGA.js
 *
 * Or via the Jest/babel transform (since the codebase uses ES modules + JSX):
 *   npx babel-node src/ai/runGA.js
 *
 * Outputs the best params found to stdout as JSON.
 */

import { runGA } from './geneticAlgorithm.js';
import { QUICK_TRAINING_SCENARIOS, TRAINING_SCENARIOS } from './trainingScenarios.js';

const useQuick = process.argv.includes('--quick');
const scenarios = useQuick ? QUICK_TRAINING_SCENARIOS : TRAINING_SCENARIOS;
const rewardFunction = process.argv.find(a => a.startsWith('--reward='))?.split('=')[1] || 'balanced';
const generations = parseInt(process.argv.find(a => a.startsWith('--generations='))?.split('=')[1] || '100');
const populationSize = parseInt(process.argv.find(a => a.startsWith('--population='))?.split('=')[1] || '30');

console.log(`Running GA: ${scenarios.length} scenarios, reward=${rewardFunction}, generations=${generations}, population=${populationSize}`);
console.log('---');

const startTime = Date.now();

const result = runGA({
    trainingScenarios: scenarios,
    rewardFunction,
    generations,
    populationSize,
    onGeneration: (gen, best) => {
        if (gen % 10 === 0 || gen < 5) {
            const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
            console.log(`Gen ${String(gen).padStart(3)}: best fitness = ${best.fitness.toFixed(6)}  (${elapsed}s elapsed)`);
        }
    },
});

const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
console.log('---');
console.log(`Done in ${elapsed}s. Best fitness: ${result.bestFitness.toFixed(6)}`);
console.log('\nBest params:');
console.log(JSON.stringify(result.bestParams, null, 2));
