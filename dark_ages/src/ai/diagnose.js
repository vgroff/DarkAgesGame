/** Shows what the AI does in each training scenario. See USAGE, or src/ai/knowledge.md. */

import { getAIParams, HAND_SET_AI_PARAMS } from './aiParams.js';
import { formatTable, readOptions } from './commandLine.js';
import { evaluateScenario } from './headlessRunner.js';
import { getTimestamp, loadResults, saveResult } from './resultFiles.js';
import { TRAINING_SCENARIOS } from './trainingScenarios.js';

const USAGE = `Show what the settlement AI does. From dark_ages/: npm run ai:diagnose -- [options]

  --params default            default (those of the reward), hand-set, latest (training result), or the name of a file in ga_results/
  --reward balanced           What to score it on, see rewardFunctions.js
  --scenario ""               Only scenarios with this in their id, e.g. Marshlands_basic
  --trace                     Save why each worker went where, as JSON in ga_results/`;

const options = readOptions(USAGE, {
    'params': 'default',
    'reward': 'balanced',
    'scenario': '',
    'trace': false,
});

const params = options.params === 'default' ? getAIParams(options.reward)
    : options.params === 'hand-set' ? HAND_SET_AI_PARAMS
    : loadResults(options.params, options.reward)[0].bestParams;

const results = TRAINING_SCENARIOS
    .filter(scenario => scenario.id.includes(options.scenario))
    .map(scenario => {
        const trace = options.trace ? [] : null;
        return { ...evaluateScenario(params, scenario, options.reward, trace), trace };
    });
if (results.length === 0) throw Error(`No scenario has "${options.scenario}" in its id`);

for (const result of results) {
    const jobs = result.jobs.filter(job => job.workers > 0).map(job => `${job.name} ${job.workers}/${job.totalJobs}`);
    console.log(`${result.scenarioId}\n  ${jobs.join(', ')}`);
}
for (const [title, key] of [['Rewards', 'metrics'], ['Values in the game', 'rawMetrics']]) {
    console.log(`\n${title}`);
    console.log(formatTable([
        ['scenario', options.reward, ...Object.keys(results[0][key])],
        ...results.map(result => [result.scenarioId, result.fitness, ...Object.values(result[key])]),
    ]));
}
if (options.trace) {
    console.log(`\nSaved ${saveResult(`trace_${getTimestamp()}.json`, { options, params, results })}`);
}
