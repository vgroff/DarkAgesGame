/**
 * jobAllocator.js
 *
 * Stateless AI job allocator. Takes a settlement and a parameter set, resets all
 * worker assignments, then greedily assigns workers one at a time using a two-phase
 * approach:
 *
 * Phase 1 — Score each RESOURCE (with score transfer for blocked resources):
 *   actualProductionPerCapita = resourceStorage.supply.variable.currentValue / population
 *
 *   idealTarget = params.idealProductionPerCapita[resource] × popDemand.idealAmount.currentValue
 *     (for resources with no pop demand: just params.idealProductionPerCapita[resource])
 *
 *   resourceNeedScore = (idealTarget - actualPerCapita) / idealTarget
 *     → 1 when producing nothing, 0 when at ideal, negative when overproducing
 *
 *   resourceScore = resourceNeedScore × resourceImportance  (if need > 0)
 *                 = resourceNeedScore / resourceImportance  (if overproducing)
 *
 *   Score transfer: if a resource's best available building requires an input that has
 *   no supply and no stock, that resource is "blocked". Its score is added to the score
 *   of the missing input resource. This means e.g. coal's score transfers to wood when
 *   the charcoal kiln needs wood but none is being produced.
 *
 * Phase 2 — Pick the best BUILDING for the highest-scoring resource:
 *   Among all buildings that produce the chosen resource and have empty slots,
 *   pick the one with the highest:
 *     buildingScore = building.productivity.currentValue × inputAvailabilityFactor
 *
 *   inputAvailabilityFactor = 0.1 if any required input has neither production nor stock,
 *                             1.0 otherwise.
 *
 * This separation means the GA params (idealProductionPerCapita, resourceImportance)
 * purely control resource allocation decisions, while building productivity is only
 * used as a tiebreaker between buildings producing the same resource. This makes the
 * GA parameters more interpretable and trainable.
 *
 * Only resources in AI_RESOURCE_NAMES are considered. Buildings producing resources
 * not in the list (housing, roads) are ignored.
 *
 * The entire allocation is re-run from scratch after every worker is placed (greedy re-scoring).
 */

import { DEFAULT_AI_PARAMS, AI_RESOURCE_NAMES } from './aiParams.js';

/**
 * Computes the input availability factor for a building.
 * Returns 0.1 if any required input resource has neither active production nor stored stock.
 * Returns 1.0 if all inputs are available.
 *
 * We check availability rather than building.minPropDemandSatisfied because that value
 * is always 1.0 when the building has 0 workers (no demand = fully satisfied), which
 * would incorrectly give full score to buildings whose inputs are unavailable.
 *
 * @param {object} building - a ResourceBuilding instance
 * @param {object} settlement - the Settlement instance
 * @returns {number} 0.1 if any input is missing, 1.0 otherwise
 */
export function inputAvailabilityFactor(building, settlement) {
    if (!building.inputResources || building.inputResources.length === 0) return 1;
    const anyMissing = building.inputResources.some(input => {
        const inputStorage = settlement.resourceStorages.find(rs => rs.resource === input.resource);
        if (!inputStorage) return true;
        const hasProduction = inputStorage.supply.variable.currentValue > 0;
        const hasStock = inputStorage.resource.cumulates && inputStorage.amount.baseValue > 0;
        return !hasProduction && !hasStock;
    });
    return anyMissing ? 0.1 : 1;
}

/**
 * Scores a resource based on how much it is needed relative to its ideal target.
 * Returns { resourceScore, resourceNeedScore, idealPerCapita, actualPerCapita } or null
 * if the resource is not in AI_RESOURCE_NAMES or has no valid ideal target.
 *
 * @param {object} resource - a Resource instance
 * @param {object} settlement - the Settlement instance
 * @param {object} params - AI params
 * @returns {{ resourceScore: number, resourceNeedScore: number } | null}
 */
export function scoreResource(resource, settlement, params) {
    if (!AI_RESOURCE_NAMES.includes(resource.name)) return null;

    const pop = settlement.populationSizeExternal.currentValue;
    if (pop <= 0) return null;

    const resourceStorage = settlement.resourceStorages.find(rs => rs.resource === resource);
    if (!resourceStorage) return null;

    const actualPerCapita = resourceStorage.supply.variable.currentValue / pop;

    const popDemand = Object.values(settlement.popDemands).find(d => d.resource === resource);
    const rationIdeal = popDemand ? popDemand.idealAmount.currentValue : 1;
    const idealPerCapita = (
        params.idealProductionPerCapita[resource.name] ??
        DEFAULT_AI_PARAMS.idealProductionPerCapita[resource.name] ??
        0.1
    ) * rationIdeal;

    if (idealPerCapita <= 0) return null;

    const importance = params.resourceImportance[resource.name] ?? DEFAULT_AI_PARAMS.resourceImportance[resource.name] ?? 1.0;
    const resourceNeedScore = (idealPerCapita - actualPerCapita) / idealPerCapita;

    const resourceScore = resourceNeedScore > 0
        ? resourceNeedScore * importance
        : resourceNeedScore / importance;

    return { resourceScore, resourceNeedScore };
}

/**
 * Computes effective resource scores with score transfer for blocked buildings.
 *
 * For each resource in AI_RESOURCE_NAMES that has capacity (buildings with empty slots):
 *   1. Compute its base resourceScore via scoreResource()
 *   2. For each candidate building that is blocked (has missing inputs), transfer
 *      this resource's score to the missing input resources.
 *      Transfer uses MAX semantics: the effective score of a target resource is
 *      max(its own base score, max of all transferred scores to it).
 *      This prevents stone bricks + stone tools + stone weaponry from stacking
 *      additively onto stone's score.
 *
 * Note: transfer happens per-building, not just when ALL buildings are blocked.
 * This means charcoal kiln transfers coal's score to wood even when peat bog exists.
 * The peat bog still competes for coal workers in Phase 2 (it has no missing inputs).
 *
 * @param {object} settlement
 * @param {object} params
 * @returns {{ scores: Map<string,number>, transfers: Array }}
 */
export function computeEffectiveResourceScores(settlement, params) {
    // Step 1: compute base scores for all resources with capacity
    const baseScores = new Map(); // resourceName → { score, resource }
    for (const resourceName of AI_RESOURCE_NAMES) {
        const rs = settlement.resourceStorages.find(s => s.resource.name === resourceName);
        if (!rs) continue;
        const hasCapacity = settlement.resourceBuildings.some(
            b => b.outputResource === rs.resource && b.emptyJobs.currentValue > 0
        );
        if (!hasCapacity) continue;
        const result = scoreResource(rs.resource, settlement, params);
        if (!result) continue;
        baseScores.set(resourceName, { score: result.resourceScore, resource: rs.resource });
    }

    // Step 2: initialise effective scores from base scores
    const effectiveScores = new Map();
    for (const [name, { score }] of baseScores) {
        effectiveScores.set(name, score);
    }

    // transferredMax: for each target resource, the max score transferred to it so far
    // Used to apply MAX semantics (not additive) for transfers
    const transferredMax = new Map(); // resourceName → max transferred score
    const transfers = [];

    // Step 3: for each resource with a positive score, check each candidate building
    // If a building is blocked (has missing inputs), transfer this resource's score
    // to the missing input resources using MAX semantics.
    for (const [resourceName, { score, resource }] of baseScores) {
        if (score <= 0) continue; // Only transfer positive (needed) scores

        // Find all buildings producing this resource that have capacity
        const candidateBuildings = settlement.resourceBuildings.filter(
            b => b.outputResource === resource && b.emptyJobs.currentValue > 0
        );

        for (const b of candidateBuildings) {
            if (!b.inputResources || b.inputResources.length === 0) continue;

            // Collect missing inputs for this building
            const missingInputNames = new Set();
            for (const input of b.inputResources) {
                const inputStorage = settlement.resourceStorages.find(rs => rs.resource === input.resource);
                if (!inputStorage) { missingInputNames.add(input.resource.name); continue; }
                const hasProduction = inputStorage.supply.variable.currentValue > 0;
                const hasStock = inputStorage.resource.cumulates && inputStorage.amount.baseValue > 0;
                if (!hasProduction && !hasStock) missingInputNames.add(input.resource.name);
            }

            if (missingInputNames.size === 0) continue; // building not blocked

            // Transfer score to each missing input using MAX semantics
            for (const missingName of missingInputNames) {
                if (!AI_RESOURCE_NAMES.includes(missingName)) continue;
                const prevMax = transferredMax.get(missingName) ?? -Infinity;
                if (score > prevMax) {
                    transferredMax.set(missingName, score);
                    transfers.push({ from: resourceName, to: missingName, amount: score });
                }
            }
        }
    }

    // Step 4: apply transferred max scores — effective = max(base, transferredMax)
    for (const [missingName, maxTransferred] of transferredMax) {
        const current = effectiveScores.get(missingName) ?? 0;
        if (maxTransferred > current) {
            effectiveScores.set(missingName, maxTransferred);
        }
    }

    return { scores: effectiveScores, transfers };
}

/**
 * Assigns all workers in the settlement to buildings using a two-phase greedy approach
 * with score transfer for blocked resources.
 *
 * Resets all worker assignments first, then each iteration:
 *   1. Computes effective resource scores (with transfer from blocked resources)
 *   2. Picks the highest-scoring resource
 *   3. Among buildings producing that resource with empty slots, picks the one with
 *      highest productivity × inputAvailabilityFactor
 *   4. Assigns one worker to that building
 * Repeats until all workers are placed or no valid assignment exists.
 *
 * @param {object} settlement - the Settlement instance
 * @param {object} params - AI params (idealProductionPerCapita, resourceImportance)
 *   Defaults to DEFAULT_AI_PARAMS if not provided.
 * @param {Array|null} trace - optional array to push per-step trace entries into
 *   (for diagnostics). Each entry: { step, topResources, chosenResource, chosenBuilding, transfers }
 */
export function allocateJobs(settlement, params = DEFAULT_AI_PARAMS, trace = null) {
    // Reset all workers to 0
    for (const building of settlement.resourceBuildings) {
        building.setNewFilledJobs(0);
    }

    let unemployed = settlement.unemployed.currentValue;
    let step = 0;
    while (unemployed > 0) {
        step++;

        // Phase 1: compute effective resource scores (with transfer)
        const { scores: effectiveScores, transfers } = computeEffectiveResourceScores(settlement, params);

        // Find best resource (any resource with capacity — blocked or not)
        let bestResourceScore = -Infinity;
        let bestResource = null;
        for (const [resourceName, score] of effectiveScores) {
            const rs = settlement.resourceStorages.find(s => s.resource.name === resourceName);
            if (!rs) continue;
            const hasCapacity = settlement.resourceBuildings.some(
                b => b.outputResource === rs.resource && b.emptyJobs.currentValue > 0
            );
            if (!hasCapacity) continue;
            if (score > bestResourceScore) {
                bestResourceScore = score;
                bestResource = rs.resource;
            }
        }

        if (!bestResource) break;

        // Phase 2: among buildings producing bestResource, pick highest productivity × inputAvailabilityFactor.
        // If the best building is blocked (inputAvailabilityFactor < 1), fall back to the best building
        // for the missing input resource instead (redirect to what's actually needed).
        let bestBuilding = null;
        let bestBuildingScore = -Infinity;
        for (const building of settlement.resourceBuildings) {
            if (building.outputResource !== bestResource) continue;
            if (building.emptyJobs.currentValue <= 0) continue;
            const bScore = building.productivity.currentValue * inputAvailabilityFactor(building, settlement);
            if (bScore > bestBuildingScore) {
                bestBuildingScore = bScore;
                bestBuilding = building;
            }
        }

        if (!bestBuilding) break;

        // If the chosen building is blocked, redirect to its missing input resource
        if (inputAvailabilityFactor(bestBuilding, settlement) < 1.0) {
            // Find the first missing input that has a building with capacity
            let redirectBuilding = null;
            let redirectScore = -Infinity;
            for (const input of (bestBuilding.inputResources || [])) {
                const inputStorage = settlement.resourceStorages.find(rs => rs.resource === input.resource);
                if (!inputStorage) continue;
                const hasProduction = inputStorage.supply.variable.currentValue > 0;
                const hasStock = inputStorage.resource.cumulates && inputStorage.amount.baseValue > 0;
                if (hasProduction || hasStock) continue; // not missing
                // Find best building for this input
                for (const b of settlement.resourceBuildings) {
                    if (b.outputResource !== input.resource) continue;
                    if (b.emptyJobs.currentValue <= 0) continue;
                    const bScore = b.productivity.currentValue * inputAvailabilityFactor(b, settlement);
                    if (bScore > redirectScore) {
                        redirectScore = bScore;
                        redirectBuilding = b;
                    }
                }
            }
            if (redirectBuilding) bestBuilding = redirectBuilding;
        }

        // Record trace entry (only first tick to keep JSON small)
        if (trace !== null) {
            // Top 5 resources by effective score as a flat object { resourceName: score }
            const topResources = {};
            [...effectiveScores.entries()]
                .sort((a, b) => b[1] - a[1])
                .slice(0, 5)
                .forEach(([name, score]) => { topResources[name] = parseFloat(score.toFixed(4)); });
            const entry = {
                unemployed,
                topResources,
                allocatedBuilding: bestBuilding.name,
            };
            if (transfers.length > 0) {
                entry.transfers = transfers.map(t => ({ from: t.from, to: t.to, amount: parseFloat(t.amount.toFixed(4)) }));
            }
            trace.push(entry);
        }

        settlement.addWorkersToBuilding(bestBuilding, 1);
        unemployed--;
    }
}
