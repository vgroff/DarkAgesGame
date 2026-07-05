/**
 * aiParams.js
 *
 * Parameter schema and default values for the job allocator AI.
 *
 * Each AI individual is defined by two numbers per resource:
 *   - idealProductionPerCapita: a multiplier on the system-determined ideal ration
 *     (popDemand.idealAmount). For resources with no pop demand (wood, stone, iron,
 *     research, labourTime, military), this is a raw production rate per person per tick.
 *   - resourceImportance: how much to weight this resource when underproducing vs
 *     overproducing. Higher = more aggressively staff buildings for this resource.
 *
 * These values are tuned by the genetic algorithm. The defaults here are hand-tuned
 * starting values intended to produce reasonable behaviour before GA training.
 *
 * Resources that have no buildings employing workers (housing, roads, tools, religion,
 * entertainment) are NOT included — the AI only operates on resourceBuildings.
 */

import { Resources } from '../game_logic/settlement/resource.js';

/**
 * The canonical list of resources the AI scores buildings for.
 * Only resources that have at least one ResourceBuilding producing them
 * (i.e. buildings that employ workers).
 *
 * Note: entertainment (Tavern) and religion (Church) ARE included here
 * because those buildings employ workers. Roads produce flow resources
 * based on building size only (no worker effect), so they are excluded.
 */
export const AI_RESOURCE_NAMES = [
    Resources.food.name,           // Farm, HuntingCabin
    Resources.coal.name,           // CharcoalKiln, CoalMine, CoalPit, PeatBog
    Resources.wood.name,           // LumberjacksHut
    Resources.beer.name,           // Brewery
    Resources.medicinalHerbs.name, // Apothecary
    Resources.entertainment.name,  // Tavern
    Resources.religion.name,       // Church
    Resources.research.name,       // Library
    Resources.labourTime.name,     // ConstructionSite
    Resources.stone.name,          // Quarry
    Resources.stoneBricks.name,    // Stonecutters
    Resources.iron.name,           // IronMine, BogIronPit
    Resources.stoneTools.name,     // Toolmaker (stone)
    Resources.ironTools.name,      // Toolmaker (iron upgrade)
    Resources.steelTools.name,     // Toolmaker (steel upgrade)
    Resources.stoneWeaponry.name,  // WeaponMaker (stone)
    Resources.ironWeaponry.name,   // WeaponMaker (iron upgrade)
    Resources.steelWeaponry.name,  // WeaponMaker (steel upgrade)
    Resources.bows.name,           // Bowyer
];

/**
 * Default parameter set — hand-tuned starting values.
 *
 * idealProductionPerCapita:
 *   For resources with a pop demand (food, coal, beer, medicinalHerbs):
 *     This is a multiplier on popDemand.idealAmount. 1.0 = target exactly the ideal ration.
 *     >1.0 = target more than the ideal (build a buffer).
 *   For resources without a pop demand (wood, stone, iron, research, etc.):
 *     This is a raw production rate per person per tick.
 *
 * resourceImportance:
 *   Higher = more aggressively staff this building when underproducing.
 *   Lower = less penalty for overproducing.
 */
export const DEFAULT_AI_PARAMS = {
    idealProductionPerCapita: {
        [Resources.food.name]:           0.7,   // multiplier on ideal ration (0.7 = 70% of ideal)
        [Resources.coal.name]:           0.7,   // multiplier on ideal ration
        [Resources.wood.name]:           0.5,   // raw rate per person per tick
        [Resources.beer.name]:           0.35,   // multiplier on ideal ration
        [Resources.medicinalHerbs.name]: 0.5,   // multiplier on ideal ration
        [Resources.entertainment.name]:  0.5,   // multiplier on ideal ration (flow resource)
        [Resources.religion.name]:       0.3,   // multiplier on ideal ration (flow resource)
        [Resources.research.name]:       0.04,  // raw rate per person per tick
        [Resources.labourTime.name]:     0.1,   // raw rate per person per tick
        [Resources.stone.name]:          0.1,   // raw rate
        [Resources.stoneBricks.name]:    0.05,  // raw rate
        [Resources.iron.name]:           0.1,   // raw rate
        [Resources.stoneTools.name]:     0.05,  // raw rate
        [Resources.ironTools.name]:      0.05,
        [Resources.steelTools.name]:     0.05,
        [Resources.stoneWeaponry.name]:  0.003, // very low — only produce when explicitly needed
        [Resources.ironWeaponry.name]:   0.003,
        [Resources.steelWeaponry.name]:  0.003,
        [Resources.bows.name]:           0.003,
    },
    resourceImportance: {
        [Resources.food.name]:           2.0,   // food is critical
        [Resources.coal.name]:           2.0,   // coal is important (health + happiness)
        [Resources.wood.name]:           1.5,   // wood is a general input
        [Resources.beer.name]:           1.1,   // beer improves happiness
        [Resources.medicinalHerbs.name]: 1.0,   // health is important
        [Resources.entertainment.name]:  0.6,   // happiness boost
        [Resources.religion.name]:       0.8,   // happiness boost (lower priority than food/health)
        [Resources.research.name]:       1.5,   // research is valuable
        [Resources.labourTime.name]:     1.2,   // construction capacity
        [Resources.stone.name]:          1.0,
        [Resources.stoneBricks.name]:    0.8,
        [Resources.iron.name]:           1.2,
        [Resources.stoneTools.name]:     1.0,
        [Resources.ironTools.name]:      1.2,
        [Resources.steelTools.name]:     1.3,
        [Resources.stoneWeaponry.name]:  0.5,   // low — weapons are situational
        [Resources.ironWeaponry.name]:   0.6,
        [Resources.steelWeaponry.name]:  0.7,
        [Resources.bows.name]:           0.5,
    },
};

/**
 * Creates a flat array of all parameter values for a given params object.
 * Used by the genetic algorithm for crossover and mutation.
 * Order: all idealProductionPerCapita values, then all resourceImportance values,
 * both in AI_RESOURCE_NAMES order.
 *
 * @param {object} params - AI params object with idealProductionPerCapita and resourceImportance
 * @returns {number[]} flat array of parameter values
 */
export function paramsToArray(params) {
    return [
        ...AI_RESOURCE_NAMES.map(name => params.idealProductionPerCapita[name]),
        ...AI_RESOURCE_NAMES.map(name => params.resourceImportance[name]),
    ];
}

/**
 * Reconstructs a params object from a flat array (inverse of paramsToArray).
 *
 * @param {number[]} arr - flat array of parameter values
 * @returns {object} params object with idealProductionPerCapita and resourceImportance
 */
export function arrayToParams(arr) {
    const n = AI_RESOURCE_NAMES.length;
    const idealSlice = arr.slice(0, n);
    const importanceSlice = arr.slice(n, 2 * n);
    return {
        idealProductionPerCapita: Object.fromEntries(
            AI_RESOURCE_NAMES.map((name, i) => [name, idealSlice[i]])
        ),
        resourceImportance: Object.fromEntries(
            AI_RESOURCE_NAMES.map((name, i) => [name, importanceSlice[i]])
        ),
    };
}

/**
 * Clamps all parameter values to valid ranges.
 * idealProductionPerCapita: min 0.001 (never zero — would cause division by zero in importanceQuotient)
 * resourceImportance: min 0.01 (never zero — used as divisor)
 *
 * @param {object} params
 * @returns {object} clamped params (mutates in place and returns)
 */
export function clampParams(params) {
    for (const name of AI_RESOURCE_NAMES) {
        params.idealProductionPerCapita[name] = Math.max(0.001, params.idealProductionPerCapita[name]);
        params.resourceImportance[name] = Math.max(0.01, params.resourceImportance[name]);
    }
    return params;
}
