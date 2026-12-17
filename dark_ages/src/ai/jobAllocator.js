/**
 * jobAllocator.js
 *
 * Assigns all workers of a settlement from scratch, one at a time. Before each worker it:
 *   1. scores every resource by how far its production is below what we want (see scoreProduction)
 *   2. passes the score of a resource on to inputs that are completely missing: if coal is needed but the
 *      kiln has no wood, then wood is needed just as much
 *   3. picks a building, in one of three ways (see CHOOSERS)
 *
 * The parameters decide which goods matter (see aiParams.js). The productivity of a building only decides
 * between buildings that make the same thing, except in 'delta' mode.
 */

import { DEFAULT_AI_PARAMS, AI_RESOURCE_NAMES } from './aiParams.js';

// ---------------------------------------------------------------------------
// Reading the settlement
// ---------------------------------------------------------------------------

function getStorage(settlement, resource) {
    return settlement.resourceStorages.find(storage => storage.resource === resource);
}

function getProduction(settlement, resource) {
    return getStorage(settlement, resource).supply.variable.currentValue;
}

function getStock(settlement, resource) {
    return resource.cumulates ? getStorage(settlement, resource).amount.baseValue : 0;
}

/** Buildings that make this resource and have room for another worker */
function getHiringBuildings(settlement, resource) {
    return settlement.resourceBuildings.filter(building =>
        building.outputResource === resource && building.emptyJobs.currentValue > 0);
}

/** Inputs that are neither produced nor in stock */
function getMissingInputs(building, settlement) {
    return building.inputResources
        .map(input => input.resource)
        .filter(resource => getProduction(settlement, resource) <= 0 && getStock(settlement, resource) <= 0);
}

/** What one worker makes per day if there are enough inputs */
function getOutputPerWorker(building) {
    return building.productivity.currentValue * building.outputResource.productionRatio;
}

/** The share [0, 1] of its inputs that the building would get if it had one more worker */
export function inputSatisfactionWithOneMore(building, settlement) {
    const output = (building.filledJobs.currentValue + 1) * getOutputPerWorker(building);
    if (output <= 0) return 1;
    return Math.min(1, ...building.inputResources.map(({ resource, multiplier }) =>
        (getProduction(settlement, resource) + getStock(settlement, resource)) / (multiplier * output / building.efficiency.currentValue)
    ));
}

/** Days of work per unit of output, including the work that goes into the inputs */
function workPerUnit(building, settlement) {
    const outputPerWorker = getOutputPerWorker(building);
    if (outputPerWorker <= 0) return 0;
    const inputWork = building.inputResources.map(({ resource, multiplier }) => {
        const producers = settlement.resourceBuildings.filter(b => b.outputResource === resource);
        const best = maxBy(producers, b => b.productivity.currentValue);
        return multiplier / building.efficiency.currentValue * (best ? workPerUnit(best, settlement) : 1 / resource.productionRatio);
    });
    return inputWork.reduce((total, work) => total + work, 1 / outputPerWorker);
}

/** The first item with the highest score, or null if there are none. Skips items that score -Infinity. */
function maxBy(items, getScore) {
    let best = null;
    let bestScore = -Infinity;
    for (const item of items) {
        const score = getScore(item);
        if (score > bestScore) {
            best = item;
            bestScore = score;
        }
    }
    return best;
}

// ---------------------------------------------------------------------------
// Scoring resources
// ---------------------------------------------------------------------------

/**
 * How much we want more of a resource, if this much of it is made per day.
 *
 *   ideal = idealProductionPerCapita, times the ideal ration if people consume it
 *   need  = 1 - production per person / ideal      (1 if nothing is made, 0 at the ideal, negative above it)
 *   score = need × importance, or need / importance if we make too much
 */
export function scoreProduction(production, resource, settlement, params) {
    const popDemand = Object.values(settlement.popDemands).find(demand => demand.resource === resource);
    const ideal = params.idealProductionPerCapita[resource.name] * (popDemand ? popDemand.idealAmount.currentValue : 1);
    const importance = params.resourceImportance[resource.name];
    const need = 1 - production / settlement.populationSizeExternal.currentValue / ideal;
    return need > 0 ? need * importance : need / importance;
}

/**
 * Score the resources that more workers could make, with the scores of blocked buildings passed on to their
 * missing inputs. An input gets the highest of its own score and those passed on, not the sum, so that stone
 * doesn't win just because many buildings need it.
 *
 * @returns {{ resource, score }[]} highest score first
 */
export function scoreResources(settlement, params) {
    const hiring = settlement.resourceStorages
        .map(storage => storage.resource)
        .filter(resource => AI_RESOURCE_NAMES.includes(resource.name))
        .filter(resource => getHiringBuildings(settlement, resource).length > 0)
        .sort((a, b) => AI_RESOURCE_NAMES.indexOf(a.name) - AI_RESOURCE_NAMES.indexOf(b.name)); // Decides ties

    const ownScores = new Map(hiring.map(resource =>
        [resource, scoreProduction(getProduction(settlement, resource), resource, settlement, params)]
    ));
    const scores = new Map(ownScores);
    for (const [resource, score] of ownScores) {
        if (score <= 0) continue;
        for (const building of getHiringBuildings(settlement, resource)) {
            for (const input of getMissingInputs(building, settlement)) {
                if (scores.has(input)) {
                    scores.set(input, Math.max(scores.get(input), score));
                }
            }
        }
    }
    return [...scores].map(([resource, score]) => ({ resource, score })).sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// Choosing a building
// ---------------------------------------------------------------------------

/** The most productive building for the top resource, or if that is blocked, one that makes a missing input */
function chooseStandard(settlement, params, scoredResources) {
    const score = building => building.productivity.currentValue * (getMissingInputs(building, settlement).length > 0 ? 0.1 : 1);
    const building = maxBy(getHiringBuildings(settlement, scoredResources[0].resource), score);
    const inputProducers = getMissingInputs(building, settlement)
        .flatMap(input => getHiringBuildings(settlement, input));
    return maxBy(inputProducers, score) ?? building;
}

/** The top resource that isn't blocked, and the building that makes it with the least work (inputs included) */
function chooseByCost(settlement, params, scoredResources) {
    for (const { resource } of scoredResources) {
        const building = maxBy(getHiringBuildings(settlement, resource), candidate => {
            const satisfaction = inputSatisfactionWithOneMore(candidate, settlement);
            return satisfaction > 0 ? -workPerUnit(candidate, settlement) / satisfaction : -Infinity;
        });
        if (building) return building;
    }
    return null;
}

/** Of the top few resources, the one whose score changes most from one more worker, for the work it takes */
function chooseByDelta(settlement, params, scoredResources) {
    const candidates = scoredResources.slice(0, params.costAdjustedTopN ?? 3).map(({ resource, score }) => {
        const realOutput = building => getOutputPerWorker(building) * inputSatisfactionWithOneMore(building, settlement);
        const building = maxBy(getHiringBuildings(settlement, resource), realOutput);
        const newScore = scoreProduction(getProduction(settlement, resource) + realOutput(building), resource, settlement, params);
        return { building, value: Math.abs(newScore - score) / (1 + workPerUnit(building, settlement)) };
    });
    return maxBy(candidates, candidate => candidate.value).building;
}

const CHOOSERS = { standard: chooseStandard, cost: chooseByCost, delta: chooseByDelta };

/**
 * @param {object} settlement
 * @param {object} params - see aiParams.js. Can also have:
 *   allocator: 'standard' (default), 'cost' or 'delta'
 *   costAdjustedTopN: how many resources 'delta' considers (default 3)
 * @param {Array|null} trace - if given, the reason for every choice is added to it
 */
export function allocateJobs(settlement, params = DEFAULT_AI_PARAMS, trace = null) {
    const chooseBuilding = CHOOSERS[params.allocator ?? 'standard'];
    if (!chooseBuilding) throw Error(`Unknown allocator: ${params.allocator}`);

    for (const building of settlement.resourceBuildings) {
        building.setNewFilledJobs(0);
    }
    // Counted here, because the population can change while we hire if people are starving
    for (let left = settlement.unemployed.currentValue; left > 0; left--) {
        const scoredResources = scoreResources(settlement, params);
        if (scoredResources.length === 0) break; // No jobs left
        const building = chooseBuilding(settlement, params, scoredResources);
        if (!building) break;
        trace?.push({
            unemployed: left,
            topResources: Object.fromEntries(scoredResources.slice(0, 5).map(({ resource, score }) => [resource.name, score])),
            building: building.name,
        });
        settlement.addWorkersToBuilding(building, 1);
    }
}
