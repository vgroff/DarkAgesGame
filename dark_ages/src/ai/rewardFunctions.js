/**
 * rewardFunctions.js
 *
 * Named reward functions ("moods") for the AI.
 * Each function takes a settlement (and optionally a game) and returns a scalar score.
 * Higher is better.
 *
 * These are used by the genetic algorithm to evaluate how well a given parameter set
 * performs. Different moods produce AIs with different priorities.
 */

import { Resources } from '../game_logic/settlement/resource.js';

// ---------------------------------------------------------------------------
// Individual metric helpers
// ---------------------------------------------------------------------------

/**
 * Popular support: the settlement's current support value.
 * support = happiness + localLegitimacy + diplomacyEffect - 1
 * Range: roughly -1 to +1 (negative = rebellion pressure building)
 */
function popularSupportReward(settlement) {
    if (settlement.support.currentValue < 0) {
        return settlement.support.currentValue*10
    }
    return settlement.support.currentValue*2;
}

/**
 * Military strength per capita.
 * Rewards settlements that maintain a strong army relative to population.
 */
function militaryReward(settlement) {
    const pop = settlement.populationSizeExternal.currentValue;
    if (pop <= 0) return 0;
    return settlement.armyStrength.currentValue / pop;
}

/**
 * Economic production: total production value across all resource buildings,
 * weighted by a simple resource value heuristic, per capita.
 * Uses the supply rate (production per tick) from each resource storage.
 */
function economicReward(settlement) {
    const pop = settlement.populationSizeExternal.currentValue;
    if (pop <= 0) return 0;

    // Simple resource value weights (relative importance of each resource's production)
    const resourceValues = {
        [Resources.food.name]:           2.0,
        [Resources.coal.name]:           1.5,
        [Resources.wood.name]:           1.0,
        [Resources.beer.name]:           0.5,
        [Resources.medicinalHerbs.name]: 1.0,
        [Resources.research.name]:       1.5,
        [Resources.labourTime.name]:     1.0,
        [Resources.stone.name]:          0.8,
        [Resources.stoneBricks.name]:    1.0,
        [Resources.iron.name]:           1.2,
        [Resources.stoneTools.name]:     1.0,
        [Resources.ironTools.name]:      1.2,
        [Resources.steelTools.name]:     1.5,
        [Resources.stoneWeaponry.name]:  0.8,
        [Resources.ironWeaponry.name]:   1.0,
        [Resources.steelWeaponry.name]:  1.2,
        [Resources.bows.name]:           1.0,
    };

    let totalValue = 0;
    for (const rs of settlement.resourceStorages) {
        const weight = resourceValues[rs.resource.name];
        if (weight) {
            totalValue += rs.supply.variable.currentValue * weight;
        }
    }
    return 0.2 * totalValue / pop;
}

/**
 * Wealth: treasury gold, normalised by population.
 * Requires the game object to access the treasury.
 */
function wealthReward(settlement, game) {
    if (!game) return 0;
    const pop = settlement.populationSizeExternal.currentValue;
    if (pop <= 0) return 0;
    return game.treasury.currentValue / pop;
}

/**
 * Health: the settlement's current health value.
 * Range: 0 to ~1.3 (TrendingVariable, snapped on day 1)
 */
function healthReward(settlement) {
    return settlement.health.currentValue;
}

/**
 * Research: accumulated research points in storage, per capita.
 */
function researchReward(settlement) {
    const pop = settlement.populationSizeExternal.currentValue;
    if (pop <= 0) return 0;
    const rs = settlement.resourceStorages.find(rs => rs.resource === Resources.research);
    if (!rs) return 0;
    return 3*rs.supply.variable.currentValue / pop;
}

/**
 * Happiness: the settlement's current happiness value.
 * Range: 0 to ~1 (TrendingVariable, snapped on day 1)
 */
function happinessReward(settlement) {
    return settlement.happiness.currentValue;
}

// ---------------------------------------------------------------------------
// Composite reward functions (moods)
// ---------------------------------------------------------------------------

/**
 * Balanced: a weighted combination of all metrics.
 * Good general-purpose AI.
 */
function balancedReward(settlement, game) {
    return (
        0.40 * popularSupportReward(settlement) +
        0.10 * healthReward(settlement) +
        0.10 * happinessReward(settlement) +
        0.10 * economicReward(settlement) +
        0.20 * researchReward(settlement) +
        0.10 * militaryReward(settlement)
    );
}

/**
 * Survivalist: prioritises health and food production above all else.
 * Good for harsh starts.
 */
function survivalistReward(settlement, game) {
    return (
        0.40 * healthReward(settlement) +
        0.30 * popularSupportReward(settlement) +
        0.20 * happinessReward(settlement) +
        0.10 * economicReward(settlement)
    );
}

/**
 * Expansionist: prioritises economic output and research.
 * Good for long-term growth.
 */
function expansionistReward(settlement, game) {
    return (
        0.35 * economicReward(settlement) +
        0.25 * researchReward(settlement) +
        0.20 * popularSupportReward(settlement) +
        0.10 * healthReward(settlement) +
        0.10 * happinessReward(settlement)
    );
}

/**
 * Warlord: prioritises military strength and popular support.
 */
function warlordReward(settlement, game) {
    return (
        0.40 * militaryReward(settlement) +
        0.30 * popularSupportReward(settlement) +
        0.15 * healthReward(settlement) +
        0.15 * economicReward(settlement)
    );
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

/**
 * All named reward functions.
 * Each is a function: (settlement, game?) => number
 */
export const REWARD_FUNCTIONS = {
    balanced:     balancedReward,
    survivalist:  survivalistReward,
    expansionist: expansionistReward,
    warlord:      warlordReward,
    // Individual metrics (useful for targeted training)
    popularSupport: popularSupportReward,
    military:       militaryReward,
    economic:       economicReward,
    wealth:         wealthReward,
    health:         healthReward,
    research:       researchReward,
    happiness:      happinessReward,
};

export const DEFAULT_REWARD_FUNCTION = 'balanced';

/**
 * Individual metric functions exported for use in readMetrics and diagnostics.
 * Each returns a scalar for a single aspect of settlement performance.
 */
export const INDIVIDUAL_METRICS = {
    support:   popularSupportReward,
    health:    healthReward,
    happiness: happinessReward,
    economic:  economicReward,
    research:  researchReward,
    military:  militaryReward,
};
