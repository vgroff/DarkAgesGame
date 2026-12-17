/**
 * Finds everything that belongs to a game, and works out again what its Variables should be.
 * Nothing in here changes the game.
 */
import { roundNumber } from '../game_logic/utils';
import { AggregatorModifier } from '../game_logic/variable/aggregator';
import { AbstractModifier, VariableModifier } from '../game_logic/variable/modifier';
import { TrendingVariable } from '../game_logic/variable/trendingVariable';
import { Variable } from '../game_logic/variable/variable';

// Not followed: explanations and subscriptions only point back to the rest of the game, and the default buildings are
// dummies for calculating prices, shared by all games.
const SKIPPED_KEYS = new Set(['subscriptions', 'explanations', 'abridgedExplanations', 'baseValueExplanations', 'defaultBuilding']);

/** Every Variable and modifier that can be reached from the game object. Takes a few ms, so reuse the result. */
export function findVariablesAndModifiers(game) {
    const seen = new Set([game]);
    const toVisit = [game];
    const variables = [];
    const modifiers = [];
    while (toVisit.length > 0) {
        const obj = toVisit.pop();
        if (obj instanceof Variable) variables.push(obj);
        else if (obj instanceof AbstractModifier) modifiers.push(obj);
        if (obj instanceof Map) toVisit.push(...[...obj.entries()].flat().filter(child => isNewObject(child, seen)));
        for (const key of Object.keys(obj)) {
            if (SKIPPED_KEYS.has(key)) continue;
            const child = obj[key];
            if (isNewObject(child, seen)) toVisit.push(child);
        }
    }
    return { variables, modifiers };
}

function isNewObject(child, seen) {
    if (child === null || typeof child !== 'object' || seen.has(child)) return false;
    seen.add(child);
    return true;
}

/** Total number of subscriptions on all Variables and modifiers. */
export function countSubscriptions({ variables, modifiers }) {
    return [...variables, ...modifiers].reduce((total, obj) => total + obj.subscriptions.length, 0);
}

/**
 * The value that a Variable should have according to its base value, modifiers, min and max.
 * For a TrendingVariable this is the value it is heading to.
 * @param {AbstractModifier} [without] leave out this modifier
 */
export function valueFromModifiers(variable, without = null) {
    let value = variable.baseValue;
    for (const modifier of variable.modifiers) {
        if (modifier !== without) value = applyModifier(modifier, value, variable.displayRound).result;
    }
    if (variable.max && value > variable.max.currentValue) return variable.max.currentValue;
    if (variable.min && value < variable.min.currentValue) return variable.min.currentValue;
    return value;
}

/** Returns { result, text, variable, textPriority }, like modifier.modify() */
export function applyModifier(modifier, value, displayRound) {
    // An aggregator's own modify() also refreshes it, which would hide it if it was outdated
    const { modify } = modifier instanceof AggregatorModifier ? VariableModifier.prototype : modifier;
    return modify.call(modifier, value, 0, displayRound);
}

/** The value that a Variable should have now. */
export function expectedValue(variable) {
    if (!(variable instanceof TrendingVariable)) return valueFromModifiers(variable);
    // Rounded at the same points as in the game, as there is a jump when it gets close to the target
    const round = value => roundNumber(value, variable.trendingRoundTo);
    const target = round(valueFromModifiers(variable));
    const start = variable.trendingValueAtTurnStart;
    const speed = target < start ? variable.trendingDownSpeed || variable.trendingSpeed
        : target > start ? variable.trendingUpSpeed || variable.trendingSpeed
        : 1;
    const value = round(speed * target + (1 - speed) * start);
    return Math.abs(value - target) < variable.smallestTrend ? target : value;
}

/**
 * Subscriptions on a Variable that no modifier or Variable in the game still uses, so they belong to a callback or were
 * left behind. The number per Variable should not keep growing.
 * @returns {Map<Variable, number>}
 */
export function countLooseSubscriptions({ variables, modifiers }) {
    const inUse = new Set();
    for (const variable of variables) {
        for (const source of [...variable.modifiers, variable.min, variable.max]) {
            if (source) inUse.add(variable._subscriptionSources.get(source));
        }
    }
    for (const modifier of modifiers) {
        inUse.add(modifier.variableSubscription);
        (modifier.variableSubscriptions || []).forEach(subscription => inUse.add(subscription));
    }
    return new Map(variables.map(variable =>
        [variable, variable.subscriptions.filter(subscription => !inUse.has(subscription)).length]
    ));
}
