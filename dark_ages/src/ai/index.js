/**
 * index.js — re-export barrel for the AI module.
 *
 * Import from here in application code:
 *   import { allocateJobs, HeadlessRunner, runGA, TRAINING_SCENARIOS } from '../ai';
 */

export { allocateJobs, scoreBuildingForWorker } from './jobAllocator.js';
export { HeadlessRunner, evaluateParams } from './headlessRunner.js';
export { REWARD_FUNCTIONS, DEFAULT_REWARD_FUNCTION } from './rewardFunctions.js';
export {
    DEFAULT_AI_PARAMS,
    AI_RESOURCE_NAMES,
    paramsToArray,
    arrayToParams,
    clampParams,
} from './aiParams.js';
export { TRAINING_SCENARIOS, QUICK_TRAINING_SCENARIOS } from './trainingScenarios.js';
export { runGA } from './geneticAlgorithm.js';
