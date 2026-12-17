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
    return 0.5*settlement.support.currentValue**0.25;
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
 * weighted by the settlement's own ideal market prices, per capita.
 * Uses the supply rate (production per tick) from each resource storage.
 * settlement.idealPrices is a plain object: { [resource.name]: price }
 */
function economicReward(settlement) {
    const pop = settlement.populationSizeExternal.currentValue;
    if (pop <= 0) return 0;

    const idealPrices = settlement.idealPrices || {};

    let totalValue = 0;
    for (const rs of settlement.resourceStorages) {
        const price = idealPrices[rs.resource.name];
        if (price != null && price > 0) {
            totalValue += rs.supply.variable.currentValue * price;
        }
    }
    // Normalise: divide by pop and scale down so the result is in a comparable range to other metrics
    return 0.1 * totalValue / pop;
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
    return settlement.health.currentValue - 0.4;
}

/**
 * Research: accumulated research points in storage, per capita.
 */
function researchReward(settlement) {
    const pop = settlement.populationSizeExternal.currentValue;
    if (pop <= 0) return 0;
    const rs = settlement.resourceStorages.find(rs => rs.resource === Resources.research);
    if (!rs) return 0;
    return 0.35*(rs.supply.variable.currentValue / pop)**0.4;
}

/**
 * Happiness: the settlement's current happiness value.
 * Range: 0 to ~1 (TrendingVariable, snapped on day 1)
 */
function happinessReward(settlement) {
    const adjusted_happiness = settlement.happiness.currentValue - 0.15;
    if (adjusted_happiness < 0) {
        return adjusted_happiness
    }
    return 0.5*adjusted_happiness**0.25;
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
        0.50 * popularSupportReward(settlement) +
        0.10 * healthReward(settlement) +
        0.10 * happinessReward(settlement) +
        0.10 * economicReward(settlement) +
        0.10 * researchReward(settlement) +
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
        0.05 * happinessReward(settlement) +
        0.20 * militaryReward(settlement)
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

/**
 * Raw settlement values — the underlying numbers that the reward functions are based on.
 * These are the actual game state values, not the transformed/scored versions.
 * Useful for understanding what the AI is actually achieving in the game world.
 *
 * @param {object} settlement
 * @param {object} game
 * @returns {{ support: number, health: number, happiness: number, researchPerCapita: number, armyStrength: number }}
 */
export function readRawValues(settlement, game) {
    const pop = settlement.populationSizeExternal.currentValue || 1;
    const researchRs = settlement.resourceStorages.find(rs => rs.resource === Resources.research);
    return {
        support:            settlement.support.currentValue,
        health:             settlement.health.currentValue,
        happiness:          settlement.happiness.currentValue,
        researchPerCapita:  researchRs ? researchRs.supply.variable.currentValue / pop : 0,
        armyStrengthPerCap: settlement.armyStrength.currentValue / pop,
    };
}
