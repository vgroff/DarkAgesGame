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
    const goods = new Map(settlement.resourceStorages.map(({ resource, supply, amount }) => {
        const producers = settlement.resourceBuildings.filter(building => building.outputResource === resource);
        const madeByBuildings = producers.reduce((total, building) => total + building.totalProduction.currentValue, 0);
        const popDemand = Object.values(settlement.popDemands).find(demand => demand.resource === resource);
        return [resource, {
            made: supply.variable.currentValue - madeByBuildings // Bought on the market
                + (resource.cumulates ? amount.baseValue / STOCK_LASTS_DAYS : 0),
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
 * Assign everyone according to planJobs(). People move one by one, so that no building is ever much emptier than it
 * was or will be: health reacts to every step, and may not recover.
 */
export function allocateJobs(settlement, params = DEFAULT_AI_PARAMS, trace = null) {
    const plan = planJobs(settlement, params, trace);
    const buildings = settlement.resourceBuildings;
    const changes = buildings.map((building, i) => plan[i] - building.filledJobs.currentValue);
    const toHire = buildings.flatMap((building, i) => Array(Math.max(0, changes[i])).fill(building));
    const toLeave = buildings.flatMap((building, i) => Array(Math.max(0, -changes[i])).fill(building));
    const addWorkers = (building, amount) => building.setNewFilledJobs(building.filledJobs.currentValue + amount);
    while (toHire.length > toLeave.length) {
        addWorkers(toHire.shift(), 1);
    }
    while (toLeave.length > 0) {
        addWorkers(toLeave.shift(), -1);
        if (toHire.length > 0) addWorkers(toHire.shift(), 1);
    }
}
