/**
 * jobAllocator.js
 *
 * Decides who works where. planJobs() assigns everyone from scratch, one worker at a time. Before each worker it:
 *   1. scores every resource by how far its production is below what we want (see scoreResource)
 *   2. takes the resource with the highest score, and the building that makes it with the least work
 *   3. if that building doesn't have enough inputs for another worker, the worker goes to whoever makes the
 *      input instead. So if coal is needed but there is too little wood, we get another lumberjack
 *
 * It plans on a copy of the numbers it needs, because trying things out in the settlement itself would have
 * effects: with nobody working, people starve, and then all buildings look unproductive.
 *
 * The parameters decide which goods matter, see aiParams.js.
 */

import { DEFAULT_AI_PARAMS, AI_RESOURCE_NAMES } from './aiParams.js';

const STOCK_LASTS_DAYS = 12; // Goods in stock count as if we use them up over this many days (a year)
const ENOUGH = 0.999; // Of the input for one more worker. Allows for rounding

/** The numbers that planJobs() needs. `workers` starts at 0, and `made` and `used` grow with every worker. */
function readSettlement(settlement) {
    const buildings = settlement.resourceBuildings.map(building => ({
        name: building.name,
        output: building.outputResource,
        outputPerWorker: building.productivity.currentValue * building.outputResource.productionRatio,
        totalJobs: building.totalJobs.currentValue,
        workers: 0,
        inputs: building.inputResources.map(({ resource, multiplier }) => ({
            resource,
            perWorker: multiplier * building.productivity.currentValue * building.outputResource.productionRatio
                / building.efficiency.currentValue,
        })),
    }));
    const goods = new Map(settlement.resourceStorages.map(storage => {
        const { resource } = storage;
        const bought = storage.outsideSupplies.reduce((total, supply) => total + supply.currentValue, 0);
        const popDemand = Object.values(settlement.popDemands).find(demand => demand.resource === resource);
        return [resource, {
            made: bought + storage.getStock() / STOCK_LASTS_DAYS,
            used: 0, // As input
            idealRation: popDemand ? popDemand.idealAmount.currentValue : 1,
        }];
    }));
    return { population: settlement.populationSizeExternal.currentValue, buildings, goods };
}

/**
 * How much we want more of a resource.
 *
 *   ideal = idealProductionPerCapita, times the ideal ration if people consume it
 *   need  = 1 - production per person / ideal      (1 if nothing is made, 0 at the ideal, negative above it)
 *   score = need × importance, or need / importance if we make too much
 */
export function scoreResource(name, productionPerCapita, idealRation, params) {
    const importance = params.resourceImportance[name];
    const need = 1 - productionPerCapita / (params.idealProductionPerCapita[name] * idealRation);
    return need > 0 ? need * importance : need / importance;
}

/**
 * The way to make more of a resource with the least work, counting the work that goes into missing inputs.
 *
 * @param {Map} goods, @param {object[]} buildings - from readSettlement()
 * @param {Array} path - the resources that this one is needed for, to not go round in circles
 * @returns {{ building, workPerUnit } | null} the building that should get the next worker, which can be one that
 *   makes an input. Null if it can't be made.
 */
function findBestWay(resource, goods, buildings, path = []) {
    if (path.includes(resource)) return null;
    let best = null;
    for (const building of buildings) {
        if (building.output !== resource || building.workers >= building.totalJobs || building.outputPerWorker <= 0) continue;
        let work = 1;
        let nextToHire = building;
        for (const input of building.inputs) {
            const { made, used } = goods.get(input.resource);
            if (made - used >= input.perWorker * ENOUGH) continue;
            const inputWay = findBestWay(input.resource, goods, buildings, [...path, resource]);
            if (!inputWay) {
                nextToHire = null;
                break;
            }
            work += input.perWorker * inputWay.workPerUnit;
            nextToHire = inputWay.building;
        }
        const workPerUnit = work / building.outputPerWorker;
        if (nextToHire && (!best || workPerUnit < best.workPerUnit)) {
            best = { building: nextToHire, workPerUnit };
        }
    }
    return best;
}

/** Add a worker, who makes as much as the inputs that are left allow */
function hire(building, goods) {
    const possible = Math.min(1, ...building.inputs.map(({ resource, perWorker }) => {
        const { made, used } = goods.get(resource);
        return Math.max(0, made - used) / perWorker;
    }));
    building.workers++;
    goods.get(building.output).made += building.outputPerWorker * possible;
    for (const { resource, perWorker } of building.inputs) {
        goods.get(resource).used += perWorker * possible;
    }
}

/**
 * Doesn't change the settlement.
 *
 * @param {object} params - see aiParams.js
 * @param {Array|null} trace - if given, the reason for every choice is added to it
 * @returns {number[]} the number of workers for each of settlement.resourceBuildings
 */
export function planJobs(settlement, params = DEFAULT_AI_PARAMS, trace = null) {
    const { population, buildings, goods } = readSettlement(settlement);
    const resources = [...goods.keys()].filter(resource => AI_RESOURCE_NAMES.includes(resource.name));
    for (let unemployed = population; unemployed > 0; unemployed--) {
        const ranking = resources.map(resource => {
            const { made, idealRation } = goods.get(resource);
            return { resource, score: scoreResource(resource.name, made / population, idealRation, params) };
        }).sort((a, b) => b.score - a.score);

        let building = null;
        for (const { resource } of ranking) {
            building = findBestWay(resource, goods, buildings)?.building;
            if (building) break;
        }
        // If nobody can do anything useful, any job will do
        building = building ?? buildings.find(({ workers, totalJobs }) => workers < totalJobs);
        if (!building) break;
        trace?.push({
            unemployed,
            topResources: Object.fromEntries(ranking.slice(0, 5).map(({ resource, score }) => [resource.name, score])),
            building: building.name,
        });
        hire(building, goods);
    }
    return buildings.map(building => building.workers);
}

/**
 * How far the production of an allocation is from what the parameters want, by the AI's own model. 0 is ideal.
 *
 * For each resource that can be made, with x = production per person / ideal (as in scoreResource):
 *   importance × (1 - x)² / 2 below the ideal, (x - 1)² / (2 × importance) above it.
 * The score of scoreResource() is how fast this falls as x rises, so planJobs() hires for the resource where it falls
 * fastest. It is a weighted squared distance from the ideal, so it can be compared between allocations of one
 * settlement on one day, not between settlements.
 *
 * @param {number[]} jobs - workers for each of settlement.resourceBuildings
 */
export function rateJobs(settlement, jobs, params = DEFAULT_AI_PARAMS) {
    const { population, buildings, goods } = readSettlement(settlement);
    // Producers first, as the game shares out inputs
    for (const building of producersFirst(buildings)) {
        const count = jobs[buildings.indexOf(building)];
        for (let i = 0; i < count; i++) hire(building, goods);
    }
    const canBeMade = new Set(buildings.filter(({ totalJobs, outputPerWorker }) => totalJobs > 0 && outputPerWorker > 0)
        .map(({ output }) => output));
    let distance = 0;
    for (const [resource, { made, idealRation }] of goods) {
        if (!canBeMade.has(resource) || !AI_RESOURCE_NAMES.includes(resource.name) || population <= 0) continue;
        const importance = params.resourceImportance[resource.name];
        const x = made / population / (params.idealProductionPerCapita[resource.name] * idealRation);
        distance += x < 1 ? importance * (1 - x) ** 2 / 2 : (x - 1) ** 2 / (2 * importance);
    }
    return distance;
}

/** The buildings in an order where those that make an input come before those that use it */
function producersFirst(buildings) {
    const depths = new Map();
    const getDepth = (building, path = []) => {
        if (path.includes(building)) return 0; // A circle; doesn't happen in the game
        if (!depths.has(building)) {
            const producers = buildings.filter(other => building.inputs.some(({ resource }) => resource === other.output));
            depths.set(building, Math.max(0, ...producers.map(producer => getDepth(producer, [...path, building]) + 1)));
        }
        return depths.get(building);
    };
    return [...buildings].sort((a, b) => getDepth(a) - getDepth(b));
}

/**
 * Assign everyone according to planJobs(). People move one by one, so that no building is ever much emptier than it
 * was or will be: health reacts to every step, and may not recover.
 */
export function allocateJobs(settlement, params = DEFAULT_AI_PARAMS, trace = null) {
    moveWorkers(settlement, planJobs(settlement, params, trace));
}

/**
 * Move workers towards a plan, one by one. The unemployed are always hired, and people always leave jobs that the plan
 * doesn't have room for if there are too few people; only moves from one job to another are limited.
 *
 * @param {number[]} plan - workers for each of settlement.resourceBuildings
 * @param {number} maxMoves - at most this many people change jobs. The moves are spread over the buildings
 * @returns {number} how many people changed jobs
 */
export function moveWorkers(settlement, plan, maxMoves = Infinity) {
    const buildings = settlement.resourceBuildings;
    const changes = buildings.map((building, i) => plan[i] - building.filledJobs.currentValue);
    const toHire = takeTurns(buildings, changes);
    const toLeave = takeTurns(buildings, changes.map(change => -change));
    const addWorkers = (building, amount) => building.setNewFilledJobs(building.filledJobs.currentValue + amount);
    while (toHire.length > toLeave.length) {
        addWorkers(toHire.shift(), 1);
    }
    let moves = 0;
    while (toLeave.length > toHire.length) {
        addWorkers(toLeave.shift(), -1);
    }
    while (toLeave.length > 0 && moves < maxMoves) {
        addWorkers(toLeave.shift(), -1);
        addWorkers(toHire.shift(), 1);
        moves++;
    }
    return moves;
}

/** Each building as often as its count, if positive, taking turns: [a, a, b] -> [a, b, a] */
function takeTurns(buildings, counts) {
    const result = [];
    const left = counts.map(count => Math.max(0, count));
    while (left.some(count => count > 0)) {
        left.forEach((count, i) => {
            if (count > 0) {
                result.push(buildings[i]);
                left[i]--;
            }
        });
    }
    return result;
}
