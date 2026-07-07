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
 * Phase 2 (standard) — Pick the best BUILDING for the highest-scoring resource:
 *   Among all buildings that produce the chosen resource and have empty slots,
 *   pick the one with the highest:
 *     buildingScore = building.productivity.currentValue × inputAvailabilityFactor
 *
 *   inputAvailabilityFactor = 0.1 if any required input has neither production nor stock,
 *                             1.0 otherwise.
 *
 * Phase 2 (cost-adjusted, enabled by params.useCostAdjustedAllocation = true):
 *   Instead of picking the top resource then the best building for it, consider the
 *   top N candidate buildings (one per top-N resources by score) and pick the one with
 *   the best score-per-manhour-cost ratio:
 *
 *   Δproduction = building.productivity × outputResource.productionRatio  (one worker's output)
 *   Δscore = marginal improvement in resource score from adding one worker
 *   inputCostPerUnit = localManhourCostPerUnit(building, settlement)
 *     — recursively computes manhours per unit output using actual building productivity
 *       (building.productivity.currentValue × productionRatio), not idealised base values.
 *       For input resources, finds the actual producing building in the settlement.
 *   inputCost = Δproduction × inputCostPerUnit  (if inputs are missing; 0 if inputs available)
 *   efficiency = Δscore / (1 + inputCost)
 *
 *   The top N is controlled by params.costAdjustedTopN (default 3).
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
 * Computes the continuous input satisfaction factor for adding one marginal worker to a building.
 * Unlike inputAvailabilityFactor (binary 0.1/1.0), this returns the actual min proportion of
 * input demand that would be satisfied by one additional worker, using current supply rates.
 *
 * For each input resource, the demand from 1 marginal worker is:
 *   demand = input.multiplier × building.productivity.currentValue × outputResource.productionRatio
 * The satisfaction ratio for that input is:
 *   min(1, inputSupply / demand)   (clamped to [0, 1])
 * The overall factor is the minimum across all inputs (weakest link).
 *
 * Returns 1.0 if the building has no inputs.
 * Returns 0 if an input has no supply at all and no stock.
 *
 * @param {object} building - a ResourceBuilding instance
 * @param {object} settlement - the Settlement instance
 * @returns {number} proportion of input demand satisfiable [0, 1]
 */
export function marginalInputSatisfaction(building, settlement) {
    if (!building.inputResources || building.inputResources.length === 0) return 1;

    const productivity = building.productivity.currentValue;
    const productionRatio = building.outputResource.productionRatio;
    // Output per worker per tick
    const outputPerWorker = productivity * productionRatio;
    if (!outputPerWorker) return 1;

    // Total workers if we add one more (the marginal worker we're evaluating)
    const currentWorkers = building.filledJobs ? building.filledJobs.currentValue : 0;
    const totalWorkersIfAdded = currentWorkers + 1;

    let minSatisfaction = 1;
    for (const input of building.inputResources) {
        const inputStorage = settlement.resourceStorages.find(rs => rs.resource === input.resource);
        if (!inputStorage) { minSatisfaction = 0; break; }

        // Supply available per tick
        const supply = inputStorage.supply.variable.currentValue;
        // Stock available (for cumulating resources)
        const stock = (inputStorage.resource.cumulates && inputStorage.amount) ? inputStorage.amount.baseValue : 0;
        const totalAvailable = supply + stock;

        // Total demand from all workers (current + 1 marginal) per tick
        // This ensures that if supply can only support N workers, adding the (N+1)th shows < 1 satisfaction
        const totalDemandIfAdded = input.multiplier * totalWorkersIfAdded * outputPerWorker;
        if (totalDemandIfAdded <= 0) continue;

        const satisfaction = Math.min(1, totalAvailable / totalDemandIfAdded);
        if (satisfaction < minSatisfaction) minSatisfaction = satisfaction;
    }
    return minSatisfaction;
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
 * Compute the marginal score improvement from adding one worker to a building.
 * Uses the resource score formula to compute the delta between current and +1 worker state.
 * Applies marginalInputSatisfaction (continuous [0,1]) to effective productivity —
 * this reflects how much of the worker's output would actually be produced given current inputs.
 *
 * @param {object} building - ResourceBuilding instance
 * @param {object} settlement - Settlement instance
 * @param {object} params - AI params
 * @param {number} currentResourceScore - current effective score for this resource
 * @returns {number} Δscore — improvement in resource score from one more worker
 */
function marginalScoreImprovement(building, settlement, params, currentResourceScore) {
    const pop = settlement.populationSizeExternal.currentValue;
    if (pop <= 0) return 0;

    const resource = building.outputResource;
    const resourceStorage = settlement.resourceStorages.find(rs => rs.resource === resource);
    if (!resourceStorage) return 0;

    // One worker's effective output per tick — scale by marginalInputSatisfaction [0,1]
    // This is a continuous measure of how much of the worker's output would actually be produced.
    const effectiveProductivity = building.productivity.currentValue * marginalInputSatisfaction(building, settlement);
    const deltaProduction = effectiveProductivity * resource.productionRatio;
    const newActualPerCapita = (resourceStorage.supply.variable.currentValue + deltaProduction) / pop;

    const popDemand = Object.values(settlement.popDemands).find(d => d.resource === resource);
    const rationIdeal = popDemand ? popDemand.idealAmount.currentValue : 1;
    const idealPerCapita = (
        params.idealProductionPerCapita[resource.name] ??
        DEFAULT_AI_PARAMS.idealProductionPerCapita[resource.name] ??
        0.1
    ) * rationIdeal;
    if (idealPerCapita <= 0) return 0;

    const importance = params.resourceImportance[resource.name] ?? DEFAULT_AI_PARAMS.resourceImportance[resource.name] ?? 1.0;
    const newNeedScore = (idealPerCapita - newActualPerCapita) / idealPerCapita;
    const newResourceScore = newNeedScore > 0
        ? newNeedScore * importance
        : newNeedScore / importance;

    return newResourceScore - currentResourceScore;
}

/**
 * Compute the local manhour cost per unit output for a building, using actual
 * settlement building productivity rather than idealised base values.
 *
 * For each unit of output:
 *   cost = 1 / (building.productivity.currentValue × outputResource.productionRatio)
 *        + Σ over inputs: input.multiplier × localManhourCostPerUnit(inputProducingBuilding)
 *
 * For input resources, we look up the actual building in the settlement that produces
 * that resource (highest productivity one). If none found, falls back to the resource's
 * defaultBuilding with base productionRatio (no local modifiers).
 *
 * @param {object} building - ResourceBuilding instance
 * @param {object} settlement - Settlement instance
 * @param {Set<string>} [visited] - resource names already in the recursion stack (cycle guard)
 * @returns {number} manhours per unit output
 */
function localManhourCostPerUnit(building, settlement, visited = new Set()) {
    const outputName = building.outputResource.name;
    if (visited.has(outputName)) return 0; // cycle guard
    visited = new Set(visited);
    visited.add(outputName);

    // Manhours for this building to produce 1 unit (using actual productivity)
    const actualProductivity = building.productivity.currentValue;
    const productionRatio = building.outputResource.productionRatio;
    if (!actualProductivity || !productionRatio) return 0;
    const ownCost = 1 / (actualProductivity * productionRatio);

    // Add input costs recursively
    if (!building.inputResources || building.inputResources.length === 0) return ownCost;

    let inputCost = 0;
    for (const input of building.inputResources) {
        const inputResource = input.resource;
        // Find the actual building in the settlement producing this input (best productivity)
        const producingBuilding = settlement.resourceBuildings
            .filter(b => b.outputResource === inputResource)
            .sort((a, b) => b.productivity.currentValue - a.productivity.currentValue)[0];

        let inputUnitCost;
        if (producingBuilding) {
            inputUnitCost = localManhourCostPerUnit(producingBuilding, settlement, visited);
        } else if (inputResource.defaultBuilding) {
            // Fallback: use defaultBuilding with base productionRatio
            const baseRatio = inputResource.productionRatio || 1;
            inputUnitCost = 1 / baseRatio;
        } else {
            inputUnitCost = 0;
        }
        inputCost += input.multiplier * inputUnitCost;
    }

    return ownCost + inputCost;
}

/**
 * Compute the input cost in manhours for one worker's output from a building.
 * Uses actual settlement building productivity (via localManhourCostPerUnit).
 * If inputs are available (production or stock), cost is 0 (no marginal cost).
 * If inputs are missing, full local price is charged.
 *
 * @param {object} building - ResourceBuilding instance
 * @param {object} settlement - Settlement instance
 * @returns {number} manhour cost per worker placed (0 if inputs available)
 */
function inputManhourCost(building, settlement) {
    // If inputs are available, no marginal cost
    if (inputAvailabilityFactor(building, settlement) >= 1.0) return 0;

    // Inputs are missing — compute local price (manhours per unit output)
    try {
        const pricePerUnit = localManhourCostPerUnit(building, settlement);
        // One worker's output per tick
        const deltaProduction = building.productivity.currentValue * building.outputResource.productionRatio;
        return deltaProduction * pricePerUnit;
    } catch (_) {
        return 0; // fallback: treat as free if price computation fails
    }
}

/**
 * Assigns all workers in the settlement to buildings using a two-phase greedy approach
 * with score transfer for blocked resources.
 *
 * Resets all worker assignments first, then each iteration:
 *   1. Computes effective resource scores (with transfer from blocked resources)
 *   2. Standard mode: picks the highest-scoring resource, then best building for it
 *      Cost-adjusted mode (params.useCostAdjustedAllocation=true): considers top N
 *      resources, picks the building with best Δscore / (1 + inputManhourCost) ratio
 *   3. Assigns one worker to that building
 * Repeats until all workers are placed or no valid assignment exists.
 *
 * @param {object} settlement - the Settlement instance
 * @param {object} params - AI params (idealProductionPerCapita, resourceImportance)
 *   Defaults to DEFAULT_AI_PARAMS if not provided.
 *   Optional: params.useCostAdjustedAllocation = true to enable cost-adjusted mode
 *   Optional: params.costAdjustedTopN = 3 (number of top resources to consider)
 * @param {Array|null} trace - optional array to push per-step trace entries into
 *   (for diagnostics). Each entry: { step, topResources, chosenResource, chosenBuilding, transfers }
 */
export function allocateJobs(settlement, params = DEFAULT_AI_PARAMS, trace = null) {
    // Reset all workers to 0
    for (const building of settlement.resourceBuildings) {
        building.setNewFilledJobs(0);
    }

    const useCostAdjusted = params.useCostAdjustedAllocation === true;
    const costAdjustedMode = params.costAdjustedMode ?? 'cost'; // 'cost' or 'delta'
    const topN = params.costAdjustedTopN ?? 3;

    let unemployed = settlement.unemployed.currentValue;
    let step = 0;
    while (unemployed > 0) {
        step++;

        // Phase 1: compute effective resource scores (with transfer)
        const { scores: effectiveScores, transfers } = computeEffectiveResourceScores(settlement, params);

        // Sort resources by score descending (needed for both modes)
        const sortedResources = [...effectiveScores.entries()]
            .filter(([resourceName]) => {
                const rs = settlement.resourceStorages.find(s => s.resource.name === resourceName);
                if (!rs) return false;
                return settlement.resourceBuildings.some(
                    b => b.outputResource === rs.resource && b.emptyJobs.currentValue > 0
                );
            })
            .sort((a, b) => b[1] - a[1]);

        if (sortedResources.length === 0) break;

        let bestBuilding = null;

        let traceCandidates = null;
        if (useCostAdjusted && costAdjustedMode === 'cost') {
            // Cost mode:
            //   1. Iterate resources in score order (highest first).
            //   2. For each resource, find the building with lowest effectiveCost =
            //      localManhourCostPerUnit(b) / marginalInputSatisfaction(b).
            //      sat=0 → Infinity (completely blocked). Skip to next resource if all blocked.
            //   3. Pick the first resource that has at least one non-blocked building.
            if (trace !== null) traceCandidates = [];

            for (const [resourceName, resourceScore] of sortedResources) {
                const rs = settlement.resourceStorages.find(s => s.resource.name === resourceName);
                if (!rs) continue;
                const resource = rs.resource;

                let bestEffectiveCost = Infinity;
                const resourceCandidates = [];

                for (const b of settlement.resourceBuildings) {
                    if (b.outputResource !== resource) continue;
                    if (b.emptyJobs.currentValue <= 0) continue;

                    const sat = marginalInputSatisfaction(b, settlement);
                    const rawCost = localManhourCostPerUnit(b, settlement);
                    // effectiveCost: lower = better. sat=0 → Infinity (never chosen).
                    const effectiveCost = sat > 0 ? rawCost / sat : Infinity;

                    resourceCandidates.push({
                        resource: resourceName,
                        resourceScore: parseFloat(resourceScore.toFixed(6)),
                        building: b.name,
                        productivity: parseFloat(b.productivity.currentValue.toFixed(4)),
                        inputSatisfaction: parseFloat(sat.toFixed(4)),
                        rawCost: parseFloat(rawCost.toFixed(6)),
                        effectiveCost: effectiveCost === Infinity ? 'Infinity' : parseFloat(effectiveCost.toFixed(6)),
                    });

                    if (effectiveCost < bestEffectiveCost) {
                        bestEffectiveCost = effectiveCost;
                        bestBuilding = b;
                    }
                }

                // If we found a non-blocked building for this resource, use it
                if (bestBuilding !== null) {
                    if (traceCandidates !== null) traceCandidates.push(...resourceCandidates);
                    break;
                }
                // Otherwise all buildings for this resource are blocked — try next resource
                if (traceCandidates !== null) traceCandidates.push(...resourceCandidates);
            }
        } else if (useCostAdjusted && costAdjustedMode === 'delta') {
            // Delta mode: consider top N resources, pick best |Δscore| / (1 + localManhourCostPerUnit) building.
            // Uses localManhourCostPerUnit (not inputManhourCost) so cost is non-zero even when inputs are available.
            // marginalInputSatisfaction is applied inside marginalScoreImprovement via effectiveProductivity.
            const candidates = sortedResources.slice(0, topN);
            let bestEfficiency = -Infinity;
            if (trace !== null) traceCandidates = [];

            for (const [resourceName, resourceScore] of candidates) {
                const rs = settlement.resourceStorages.find(s => s.resource.name === resourceName);
                if (!rs) continue;
                const resource = rs.resource;

                // Find best building for this resource (highest productivity × marginalInputSatisfaction)
                let candidateBuilding = null;
                let candidateBuildingScore = -Infinity;
                for (const b of settlement.resourceBuildings) {
                    if (b.outputResource !== resource) continue;
                    if (b.emptyJobs.currentValue <= 0) continue;
                    const bScore = b.productivity.currentValue * marginalInputSatisfaction(b, settlement);
                    if (bScore > candidateBuildingScore) {
                        candidateBuildingScore = bScore;
                        candidateBuilding = b;
                    }
                }
                if (!candidateBuilding) continue;

                // Compute efficiency = |Δscore| / (1 + localManhourCostPerUnit)
                // Δscore is negative (adding a worker reduces need score). Math.abs so higher = better.
                // localManhourCostPerUnit gives actual cost even when inputs are available.
                const inputSatisfaction = marginalInputSatisfaction(candidateBuilding, settlement);
                const deltaScore = marginalScoreImprovement(candidateBuilding, settlement, params, resourceScore);
                const cost = localManhourCostPerUnit(candidateBuilding, settlement);
                const efficiency = Math.abs(deltaScore) / (1 + cost);

                if (traceCandidates !== null) {
                    traceCandidates.push({
                        resource: resourceName,
                        resourceScore: parseFloat(resourceScore.toFixed(6)),
                        building: candidateBuilding.name,
                        productivity: parseFloat(candidateBuilding.productivity.currentValue.toFixed(4)),
                        inputSatisfaction: parseFloat(inputSatisfaction.toFixed(4)),
                        deltaScore: parseFloat(deltaScore.toFixed(6)),
                        inputCost: parseFloat(cost.toFixed(6)),
                        efficiency: parseFloat(efficiency.toFixed(6)),
                    });
                }

                if (efficiency > bestEfficiency) {
                    bestEfficiency = efficiency;
                    bestBuilding = candidateBuilding;
                }
            }
        } else {
            // Standard mode: pick top resource, then best building for it
            const [bestResourceName, bestResourceScore] = sortedResources[0];
            const bestRs = settlement.resourceStorages.find(s => s.resource.name === bestResourceName);
            if (!bestRs) break;
            const bestResource = bestRs.resource;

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

            // If the chosen building is blocked, redirect to its missing input resource
            if (bestBuilding && inputAvailabilityFactor(bestBuilding, settlement) < 1.0) {
                let redirectBuilding = null;
                let redirectScore = -Infinity;
                for (const input of (bestBuilding.inputResources || [])) {
                    const inputStorage = settlement.resourceStorages.find(rs => rs.resource === input.resource);
                    if (!inputStorage) continue;
                    const hasProduction = inputStorage.supply.variable.currentValue > 0;
                    const hasStock = inputStorage.resource.cumulates && inputStorage.amount.baseValue > 0;
                    if (hasProduction || hasStock) continue;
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
        }

        if (!bestBuilding) break;

        // Record trace entry
        if (trace !== null) {
            const topResources = {};
            sortedResources
                .slice(0, 5)
                .forEach(([name, score]) => { topResources[name] = parseFloat(score.toFixed(4)); });
            const entry = {
                unemployed,
                topResources,
                allocatedBuilding: bestBuilding.name,
                mode: useCostAdjusted ? `cost-adjusted-${costAdjustedMode}` : 'standard',
            };
            if (transfers.length > 0) {
                entry.transfers = transfers.map(t => ({ from: t.from, to: t.to, amount: parseFloat(t.amount.toFixed(4)) }));
            }
            if (traceCandidates !== null) {
                entry.candidates = traceCandidates;
            }
            trace.push(entry);
        }

        settlement.addWorkersToBuilding(bestBuilding, 1);
        unemployed--;
    }
}
