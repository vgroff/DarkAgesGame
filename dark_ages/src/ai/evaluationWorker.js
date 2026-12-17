/** Runs in a worker thread, see evaluationPool.js. Plain Node starts this file, so it can't use import. */

'use strict';

require('./nodeSetup.js');
const { parentPort } = require('worker_threads');
const { evaluateParams } = require('./headlessRunner.js');

parentPort.on('message', ({ params, scenarios, rewardName }) => {
    try {
        parentPort.postMessage({ result: evaluateParams(params, scenarios, rewardName) });
    } catch (error) {
        parentPort.postMessage({ error: error.stack });
    }
});
