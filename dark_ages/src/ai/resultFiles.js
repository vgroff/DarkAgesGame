/** Saving and loading the results of training, in src/ai/ga_results/ (not in git), and the parameters, in src/ai/params/ */

import fs from 'fs';
import path from 'path';

export const RESULTS_FOLDER = path.join(__dirname, 'ga_results');
export const PARAMS_FOLDER = path.join(__dirname, 'params');

/** @returns {string} the path of the file */
export function saveResult(filename, data) {
    fs.mkdirSync(RESULTS_FOLDER, { recursive: true });
    const file = path.join(RESULTS_FOLDER, filename);
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
    return file;
}

/**
 * Load earlier training results.
 *
 * @param {string} which - 'latest', 'all', or the name of a file in ga_results/
 * @param {string} rewardName - 'latest' and 'all' only look at training for this reward
 */
export function loadResults(which, rewardName) {
    let filenames = [which];
    if (which === 'latest' || which === 'all') {
        // Names are <reward>_<final or checkpoint>_<time>.json
        const getTime = filename => filename.split('_').at(-1);
        filenames = (fs.existsSync(RESULTS_FOLDER) ? fs.readdirSync(RESULTS_FOLDER) : [])
            .filter(filename => filename.startsWith(`${rewardName}_`) && filename.endsWith('.json'))
            .sort((a, b) => getTime(a).localeCompare(getTime(b)));
        if (filenames.length === 0) throw Error(`No results for "${rewardName}" in ${RESULTS_FOLDER}`);
        if (which === 'latest') filenames = filenames.slice(-1);
    }
    return filenames.map(filename => JSON.parse(fs.readFileSync(path.join(RESULTS_FOLDER, filename), 'utf8')));
}

/** Makes `params` those of the reward, see getAIParams(). @returns {string} the path of the file */
export function saveParams(rewardName, params) {
    const file = path.join(PARAMS_FOLDER, `${rewardName}.json`);
    const round = values => Object.fromEntries(Object.entries(values).map(([name, value]) => [name, Number(value.toPrecision(4))]));
    fs.writeFileSync(file, JSON.stringify({
        idealProductionPerCapita: round(params.idealProductionPerCapita),
        resourceImportance: round(params.resourceImportance),
    }, null, 4) + '\n');
    return file;
}

export function getTimestamp() {
    return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}
