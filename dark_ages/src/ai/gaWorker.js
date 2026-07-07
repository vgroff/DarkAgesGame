/**
 * gaWorker.js
 *
 * Worker thread script for parallel GA evaluation.
 *
 * This file is loaded by Node.js worker_threads directly (not via Jest/Babel),
 * so it uses @babel/register to handle ES module imports at runtime.
 *
 * Protocol:
 *   Main thread → worker:  { tasks: [{ genes, scenarios, rewardFunction, allocatorOptions }] }
 *   Worker → main thread:  { results: [{ fitness, metrics, rawMetrics }] }
 *   On error:              { error: string }
 *
 * Each task evaluates one individual (gene array) across its given scenarios.
 * allocatorOptions (optional) is merged into params after gene decode — used to
 * thread allocator mode flags (e.g. useCostAdjustedAllocation) without polluting
 * the gene space.
 */

'use strict';

// Register Babel transform so we can import ES modules (game code uses import/export).
// @babel/register exports { default: fn, revert: fn } as an ES module interop object.
const babelRegister = require('@babel/register');
const registerFn = babelRegister.default || babelRegister;
registerFn({
    presets: [
        [
            require.resolve('babel-preset-react-app'),
            { runtime: 'automatic' },
        ],
    ],
    babelrc: false,
    configFile: false,
    // Only transform files in src/ — leave node_modules alone
    ignore: [/node_modules/],
    // Cache transforms to disk for speed on repeated runs
    cache: true,
    extensions: ['.js', '.jsx', '.ts', '.tsx', '.mjs'],
});

// Set NODE_ENV before loading any transformed modules
process.env.NODE_ENV = process.env.NODE_ENV || 'test';

const { workerData, parentPort } = require('worker_threads');

// Set up a jsdom environment so that MUI/emotion (loaded transitively by game code)
// can call document.querySelectorAll, document.createElement, etc. at module load time.
// This mirrors what Jest's jsdom testEnvironment provides.
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
    url: 'http://localhost',
    pretendToBeVisual: false,
});

// Some globals are getter-only in Node.js worker threads — use defineProperty to override them
function setGlobal(name, value) {
    try {
        global[name] = value;
    } catch (_) {
        Object.defineProperty(global, name, { value, writable: true, configurable: true });
    }
}

setGlobal('window',      dom.window);
setGlobal('document',    dom.window.document);
setGlobal('navigator',   dom.window.navigator);
setGlobal('HTMLElement', dom.window.HTMLElement);

// jsdom's URL doesn't implement createObjectURL/revokeObjectURL (browser-only blob APIs).
// Stub them so variable.js's makeTextFile() doesn't throw.
const domURL = dom.window.URL;
if (!domURL.createObjectURL) domURL.createObjectURL = () => 'blob:mock';
if (!domURL.revokeObjectURL) domURL.revokeObjectURL = () => {};
setGlobal('URL', domURL);

// Now we can safely import the game code (transformed by Babel above)
const { evaluateParams } = require('./headlessRunner.js');
const { clampParams, arrayToParams } = require('./aiParams.js');
const { REWARD_FUNCTIONS } = require('./rewardFunctions.js');

/**
 * Evaluate a single individual (gene array) across the given scenarios.
 * @param {number[]} genes
 * @param {object[]} scenarios
 * @param {string} rewardFunction
 * @param {object|null} allocatorOptions - optional extra params merged after gene decode
 * @returns {{ fitness: number, metrics: object, rawMetrics: object }}
 */
function evaluateTask(genes, scenarios, rewardFunction, allocatorOptions) {
    const params = clampParams(arrayToParams(genes));
    if (allocatorOptions) Object.assign(params, allocatorOptions);
    return evaluateParams(params, scenarios, rewardFunction);
}

// Process the batch of tasks sent from the main thread
try {
    const { tasks } = workerData;
    const results = tasks.map(({ genes, scenarios, rewardFunction, allocatorOptions }) =>
        evaluateTask(genes, scenarios, rewardFunction, allocatorOptions ?? null)
    );
    parentPort.postMessage({ results });
} catch (err) {
    parentPort.postMessage({ error: err.message + '\n' + err.stack });
}
