/**
 * rewardFunctions.js
 *
 * Named reward functions ("moods") for the AI.
 * Each function takes a settlement (and optionally a game) and returns a scalar score.
 * Higher is better.
 *
 * The genetic algorithm maximises one of these. Different moods should give AIs with different priorities.
 */

import { Resources } from '../game_logic/settlement/resource.js';
import { usePriority } from '../game_logic/settlement/allocation.js';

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
 * Military strength per capita. This counts armed soldiers, not weapons, and the AI doesn't arm soldiers.
 * So it is 0 in the training scenarios, whatever the AI does.
 */
function militaryReward(settlement) {
    const pop = settlement.populationSizeExternal.currentValue;
    if (pop <= 0) return 0;
    return settlement.armyStrength.currentValue / pop;
}

/**
 * Economic production: the value of what is left over for people, the market and storage each day, at the
 * settlement's ideal prices, per person. That is everything added to a storage (made or bought) minus what buildings
 * take out of it as inputs, so wood that becomes charcoal only counts as charcoal. It is negative for an input that
 * comes out of the stock.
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
            const usedByBuildings = rs.demands
                .filter(demand => demand.user.priority === usePriority.buildings)
                .reduce((total, demand) => total + demand.taken.currentValue, 0);
            totalValue += (rs.supply.variable.currentValue - usedByBuildings) * price;
        }
    }
    // Normalise: divide by pop and scale down so the result is in a comparable range to other metrics
    return 0.1 * totalValue / pop;
}

/**
 * Wealth: treasury gold, normalised by population.
 * The AI doesn't trade, so on day 0 this only changes if storages overflow.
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
 * Research: points produced per day, per capita.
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

/** The parts that the composite rewards are made of */
const INDIVIDUAL_METRICS = {
    support:   popularSupportReward,
    health:    healthReward,
    happiness: happinessReward,
    economic:  economicReward,
    research:  researchReward,
    military:  militaryReward,
};

/** @returns {object} the score of each part: { support, health, happiness, economic, research, military } */
export function readMetrics(settlement, game) {
    return Object.fromEntries(Object.entries(INDIVIDUAL_METRICS).map(([name, getScore]) => [name, getScore(settlement, game)]));
}

/** The values in the game that the rewards are based on */
export function readRawValues(settlement) {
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
