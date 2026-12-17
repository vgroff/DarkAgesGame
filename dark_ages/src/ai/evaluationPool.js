/**
 * evaluationPool.js
 *
 * Evaluates many sets of parameters, on several processor cores if asked. Every worker loads the whole game, which
 * takes seconds and a few hundred MB, so they are kept until close() instead of being started for every batch.
 */

import path from 'path';
import { Worker } from 'worker_threads';
import { evaluateParams } from './headlessRunner.js';

const MAX_WORKER_HEAP_MB = 512; // It normally uses about 60. Better to stop than to fill the memory.

export class EvaluationPool {
    /** With 1 worker, everything simply runs here */
    constructor(numWorkers = 1) {
        const script = path.join(__dirname, 'evaluationWorker.js');
        this.workers = numWorkers > 1 ? Array.from({ length: numWorkers }, () =>
            new Worker(script, { resourceLimits: { maxOldGenerationSizeMb: MAX_WORKER_HEAP_MB } })) : [];
    }

    /** @returns {Promise<object[]>} the result of evaluateParams() for every params, in the same order */
    async evaluate(paramsList, scenarios, rewardName) {
        if (this.workers.length === 0) {
            return paramsList.map(params => evaluateParams(params, scenarios, rewardName));
        }
        const results = [];
        let next = 0;
        await Promise.all(this.workers.map(async worker => {
            while (next < paramsList.length) {
                const i = next++;
                results[i] = await askWorker(worker, { params: paramsList[i], scenarios, rewardName });
            }
        }));
        return results;
    }

    async close() {
        await Promise.all(this.workers.map(worker => worker.terminate()));
    }
}

function askWorker(worker, task) {
    return new Promise((resolve, reject) => {
        const onMessage = ({ result, error }) => {
            worker.off('error', reject);
            error ? reject(Error(`Evaluation failed: ${error}`)) : resolve(result);
        };
        worker.once('message', onMessage);
        worker.once('error', reject);
        worker.postMessage(task);
    });
}
