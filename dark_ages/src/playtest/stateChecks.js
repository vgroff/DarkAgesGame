/**
 * Checks on the game as it is now. Each takes (game, found, report), where `found` comes from
 * findVariablesAndModifiers() and report(props) adds a problem. They don't change the game. The last argument is
 * { isSettled, unsettled }: whether all Variables settled, or were still changing each other when the game stopped
 * calculating, and the Set of Variables that have had a slightly different value since.
 */
import { TrendingVariable } from '../game_logic/UIUtils';
import { MilitaryUnits } from '../game_logic/settlement/military';
import { applyModifier, expectedValue } from './gameObjects';
import { isClose } from './problem';
import { describeVariable } from './variablePaths';

/**
 * If Variables that change each other in a circle didn't settle, what follows from them may be this far off, as a
 * proportion (or 1, for small numbers), until it is right again.
 */
const MAX_UNSETTLED = 0.1;
export const NOT_SETTLED = 'Variables that change each other in a circle had not settled';

/** Whether it is as expected, or only a bit off because a circle didn't settle. Remembers that for `key` in `unsettled`. */
function isSettling(key, actual, expected, proportion, absolute, { isSettled, unsettled }) {
    if (isClose(actual, expected, proportion, absolute)) {
        unsettled.delete(key);
        return true;
    }
    if ((isSettled && !unsettled.has(key)) || !isClose(actual, expected, MAX_UNSETTLED, 1)) return false;
    unsettled.add(key); // It may catch up on one of the next days
    return true;
}

/** Which settlement it is about: the first one has no prefix, like in variablePaths.js */
const nameOf = (game, settlement) => game.settlements[0] === settlement ? '' : `${settlement.name}/`;

export function checkNumbers(game, { variables, modifiers }, report) {
    const isBad = value => typeof value === 'number' && !Number.isFinite(value);
    for (const variable of variables) {
        for (const key of ['currentValue', 'baseValue', 'expectedChange', 'excessAmount', 'valueAtTurnStart', 'currentlyTrendingTo', 'trendingValueAtTurnStart']) {
            if (isBad(variable[key])) {
                report({ check: 'bad number', severity: 'error', about: `${describeVariable(game, variable)} (${key})`, actual: variable[key], expected: 'a number' });
            }
        }
        if (typeof variable.currentValue !== 'number') {
            report({ check: 'bad number', severity: 'error', about: describeVariable(game, variable), actual: variable.currentValue, expected: 'a number' });
        }
    }
    for (const modifier of modifiers) {
        const badKey = ['scale', 'bias', 'offset', 'exponent', 'invLogitSpeed', 'customPriority'].find(key => isBad(modifier[key]));
        if (badKey) report({ check: 'bad number', severity: 'error', about: `${badKey} of modifier ${modifier.name}`, actual: modifier[badKey], expected: 'a number' });
    }
}

/** Every Variable has the value that follows from its base value and modifiers, and is within its limits. */
export function checkVariables(game, { variables }, report, progress) {
    for (const variable of variables) {
        const value = variable.currentValue;
        if (!Number.isFinite(value)) continue; // Reported by checkNumbers()
        let expected;
        try {
            expected = expectedValue(variable);
        } catch (error) {
            report({ check: 'outdated value', severity: 'error', about: describeVariable(game, variable), actual: value, expected: `an error: ${error.message}` });
            continue;
        }
        const tolerance = variable instanceof TrendingVariable ? 2e-3 : 1e-3; // Trending ones are rounded to 3 decimals
        if (!isSettling(variable, value, expected, 1e-3, tolerance, progress)) {
            report({ check: 'outdated value', severity: 'error', about: describeVariable(game, variable), actual: value, expected,
                explanation: `It does not match its own base value and modifiers.${progress.isSettled ? '' : ` ${NOT_SETTLED}.`}` });
        }
        const { min, max } = variable;
        if (min && max && min.currentValue > max.currentValue + 1e-6) {
            report({ check: 'out of bounds', severity: 'error', about: describeVariable(game, variable), actual: `a minimum of ${min.currentValue}`, expected: `at most its maximum, ${max.currentValue}` });
        } else if (max && value > max.currentValue && !isClose(value, max.currentValue)) {
            report({ check: 'out of bounds', severity: 'error', about: describeVariable(game, variable), actual: value, expected: `at most ${max.currentValue}` });
        } else if (min && value < min.currentValue && !isClose(value, min.currentValue)) {
            report({ check: 'out of bounds', severity: 'error', about: describeVariable(game, variable), actual: value, expected: `at least ${min.currentValue}` });
        }
    }
}

const NUMBERS = /-?\d+(?:\.\d+)?(?:e-?\d+)?/g;

/** Whether two texts are the same, except for small differences in their numbers. */
function isSameText(a, b) {
    if (a === b) return true;
    if (a.replace(NUMBERS, '#') !== b.replace(NUMBERS, '#')) return false;
    const otherNumbers = b.match(NUMBERS).map(Number);
    return a.match(NUMBERS).every((number, i) => isClose(Number(number), otherNumbers[i], 5e-3, 0.011));
}

/** The tooltip has a line for every modifier that does something, with up-to-date numbers. */
export function checkTooltips(game, { variables }, report, { unsettled }) {
    for (const variable of variables) {
        if (unsettled.has(variable)) continue; // Its tooltip belongs to its old value, see checkVariables()
        let value = variable.baseValue;
        const expectedLines = [];
        try {
            for (const modifier of variable.modifiers) {
                const { result, text, variable: source, textPriority } = applyModifier(modifier, value, variable.displayRound);
                // A modifier that (almost) does nothing may or may not have a line
                expectedLines.push({ text, source, type: modifier.type, hasOwnText: textPriority || !source, isOptional: isClose(result, value, 1e-4, 1e-6) });
                value = result;
            }
        } catch {
            continue; // Reported by checkVariables()
        }
        const lines = variable.abridgedExplanations.filter(line => line && line.type && !variable.baseValueExplanations.includes(line)); // Those without a type are about a limit
        const problem = findWrongLine(lines, expectedLines);
        if (problem) {
            report({
                check: 'outdated tooltip', severity: 'text', about: describeVariable(game, variable), ...problem,
                explanation: 'The tooltip is only made again when the value changes.',
            });
        }
    }
}

function findWrongLine(lines, expectedLines) {
    let i = 0;
    for (const expected of expectedLines) {
        const line = lines[i];
        // The type as well, as two modifiers can have the same Variable (the population freeze: min and max of 1)
        if (!line || line.variable !== expected.source || line.type !== expected.type) {
            if (expected.isOptional) continue;
            return { actual: line ? line.text : 'a missing line', expected: expected.text };
        }
        i += 1;
        // Other lines show the source Variable itself, so those are always up to date
        if (expected.hasOwnText && !isSameText(line.text, expected.text)) return { actual: line.text, expected: expected.text };
    }
    return lines[i] ? { actual: `an extra line: ${lines[i].text}`, expected: 'no such modifier' } : null;
}

export function checkPopulation(game, found, report) {
    for (const settlement of game.settlements) {
        const prefix = nameOf(game, settlement);
        const population = settlement.populationSizeExternal.currentValue;
        const problem = props => report({ check: 'people', severity: 'error', ...props, about: prefix + props.about });
        if (population < 0) problem({ about: 'population', actual: population, expected: 'at least 0' });

        let workers = 0;
        for (const building of settlement.resourceBuildings) {
            const filled = building.filledJobs.currentValue;
            const total = building.totalJobs.currentValue;
            workers += filled;
            if (filled < 0 || !Number.isInteger(filled)) problem({ about: `workers of the ${building.id}`, actual: filled, expected: 'a whole number, at least 0' });
            if (filled > total) problem({ about: `workers of the ${building.id}`, actual: filled, expected: `at most its ${total} jobs` });
        }
        if (workers > population) problem({ about: 'number of workers', actual: workers, expected: `at most the population, ${population}` });
        if (settlement.unemployed.currentValue !== population - workers) {
            problem({ about: 'unemployed', actual: settlement.unemployed.currentValue, expected: population - workers, explanation: 'Population minus workers.' });
        }

        const housed = settlement.totalHousedInternal.currentValue;
        const homeless = settlement.homelessInternal.currentValue;
        const people = settlement.populationSizeInternal.currentValue;
        if (!isClose(housed + homeless, people, 1e-3, 1) || homeless < 0) {
            problem({ about: 'housed + homeless', actual: housed + homeless, expected: people, explanation: 'Everyone either has a home or not.' });
        }
    }
}

export function checkArmy(game, found, report) {
    for (const settlement of game.settlements) {
        const prefix = nameOf(game, settlement);
        const population = settlement.populationSizeExternal.currentValue;
        let soldiers = 0;
        let strength = 0;
        for (const { resource, amount } of settlement.army.getUnitStorages()) {
            const count = amount.currentValue;
            soldiers += count;
            strength += count * MilitaryUnits.attackValues[resource.name];
            if (count < 0 || !isClose(count, Math.round(count), 0, 1e-6)) {
                report({ check: 'army', severity: 'error', about: `${prefix}number of ${resource.name}`, actual: count, expected: 'a whole number, at least 0' });
            }
        }
        if (soldiers > population) report({ check: 'army', severity: 'error', about: `${prefix}soldiers`, actual: soldiers, expected: `at most the population, ${population}` });
        if (!isClose(settlement.soldiers.currentValue, soldiers)) {
            report({ check: 'army', severity: 'error', about: `${prefix}soldiers`, actual: settlement.soldiers.currentValue, expected: soldiers });
        }
        strength *= settlement.armyStrengthStrategyModifier.variable.currentValue;
        if (!isClose(settlement.armyStrength.currentValue, strength, 1e-3, 0.01)) {
            report({ check: 'army', severity: 'error', about: `${prefix}army strength`, actual: settlement.armyStrength.currentValue, expected: strength, explanation: 'Units times their attack value, times the effect of the strategy of the leader.' });
        }
    }
}

/** Stock, storage space, and whether the available goods are shared out according to the priorities. */
export function checkStorages(game, found, report) {
    for (const settlement of game.settlements) {
        for (const storage of settlement.resourceStorages) {
            const { resource, amount, demands, cumulates } = storage;
            const about = `${nameOf(game, settlement)}${resource.name}`;
            if (amount.currentValue < 0 || amount.baseValue < 0) {
                report({ check: 'negative stock', severity: 'error', about, actual: Math.min(amount.currentValue, amount.baseValue), expected: 'at least 0' });
            }
            if (cumulates && resource.storageMultiplier && amount.currentValue > storage.totalStorage.currentValue * 1.001 + 1e-3) {
                report({ check: 'too much stock', severity: 'error', about, actual: amount.currentValue, expected: `at most ${storage.totalStorage.currentValue}` });
            }
            const supply = storage.supply.variable.currentValue;
            const available = (cumulates ? amount.baseValue : 0) + supply;
            // A building cost that what is there today can't pay is owed the next day (ResourceStorage.unpaidAtTheEnd), not used
            const demand = storage.demand.variable.currentValue;
            const used = demand - Math.min(storage.owedToday.currentValue, Math.max(0, demand - available));
            if (used > available && !isClose(used, available, 1e-3, 0.01)) {
                report({ check: 'goods from nothing', severity: 'error', about, actual: used, expected: `at most ${available}`, explanation: 'More is used today than there is.' });
            }
            if (supply < -1e-6) report({ check: 'negative production', severity: 'error', about, actual: supply, expected: 'at least 0' });

            // What is owed for building is paid first (allocation.js), the rest is shared out
            const owedPaid = Math.min(storage.owedToday.currentValue, Math.max(0, available));
            if (!storage.allocator.isCautious) checkShares(about, available - owedPaid, owedPaid, demands, report);
        }
    }
}

/**
 * Those who need it are served in rounds. In a round everyone gets the same part of what they need, unless they can do
 * with less because they lack something else. If that part is less than everything, nothing may be left.
 */
function checkShares(about, available, owedPaid, demands, report) {
    const rounds = new Map();
    demands.filter(({ amount }) => amount.currentValue > 0).forEach(need => rounds.set(need.user.round, [...(rounds.get(need.user.round) || []), need]));
    let left = available;
    for (const [, needs] of [...rounds].sort(([a], [b]) => a - b)) {
        const wanted = needs.reduce((total, { amount }) => total + amount.currentValue, 0);
        const before = left;
        left -= needs.reduce((total, { taken }) => total + taken.currentValue, 0);
        const proportions = needs.map(({ proportion }) => proportion.currentValue);
        const [highest, lowest] = [Math.max(...proportions), Math.min(...proportions)];
        const names = needs.map(({ user }) => user.name).join(' and ');
        const problem = props => report({ check: 'shares of goods', severity: 'error', about: `${about} for ${names}`, explanation: `They want ${wanted.toFixed(2)}, and there is ${before.toFixed(2)} for them${owedPaid > 0 ? ` (after ${owedPaid.toFixed(2)} owed for building, paid first)` : ''}.`, ...props });
        if (!isClose(highest, lowest, 1e-3)) return problem({ actual: `between ${lowest} and ${highest} of it`, expected: 'the same part for everyone' });
        if (lowest < 0 || highest > 1) return problem({ actual: `${highest} of it`, expected: 'from 0 to 1 of it' });
        if (highest < 1 - 1e-3 && left > 0.02 + 1e-3 * before) return problem({ actual: `${left.toFixed(2)} left over`, expected: 'nothing, as they did not get everything' });
    }
}

/** Production follows from the workers and inputs, and goes to the right storage exactly once. */
export function checkBuildings(game, found, report) {
    for (const settlement of game.settlements) {
        const ids = settlement.getBuildings().map(building => building.id);
        ids.filter((id, i) => ids.indexOf(id) !== i).forEach(id => report({
            check: 'building', severity: 'warning', about: `${nameOf(game, settlement)}${id}`, actual: 'listed twice', expected: 'listed once',
            explanation: 'Looking it up by id only finds the first one.',
        }));
        for (const building of settlement.getBuildings()) {
            const about = `${nameOf(game, settlement)}${building.id}`;
            const size = building.size.currentValue;
            if (size < 0 || !Number.isInteger(size)) report({ check: 'building', severity: 'error', about: `size of ${about}`, actual: size, expected: 'a whole number, at least 0' });
            if (!building.outputResource) continue; // Only the storage
            const suppliers = settlement.resourceStorages.filter(storage => storage.supply.variable.modifiers.some(({ variable }) => variable === building.totalProduction));
            if (suppliers.length !== 1 || suppliers[0].resource !== building.outputResource) {
                report({ check: 'building', severity: 'error', about: `destination of the output of ${about}`, actual: suppliers.map(({ resource }) => resource.name).join(' and ') || 'nowhere', expected: building.outputResource.name });
            }
            building.inputResources.forEach(({ resource }) => {
                const storage = settlement.resourceStorages.find(storage => storage.resource === resource);
                const count = storage.demands.filter(({ amount }) => amount.owner === building).length;
                if (count !== 1) report({ check: 'building', severity: 'error', about: `times that ${about} asks for ${resource.name}`, actual: count, expected: 1 });
            });
            const hasSource = building.filledJobs.currentValue > 0 || building.passiveProduction;
            // Variable ignores changes below 1e-8, so what was a tiny bit more than 0 can stay there
            if (!hasSource && Math.abs(building.totalProduction.currentValue) > 1e-8) {
                report({ check: 'building', severity: 'error', about: `output of ${about}`, actual: building.totalProduction.currentValue, expected: 0, explanation: 'Nobody works there.' });
            }
        }
    }
}

/** Each building uses as much as its output needs. The numbers of today, see checkDayChange() for what is really used. */
export function checkRecipes(game, found, report, progress) {
    for (const settlement of game.settlements) {
        for (const building of settlement.resourceBuildings) {
            const output = building.totalProduction.currentValue;
            for (const { resource, multiplier } of building.inputResources) {
                const storage = settlement.resourceStorages.find(storage => storage.resource === resource);
                const demand = storage.demands.find(({ amount }) => amount.owner === building);
                if (!demand) continue; // Reported by checkBuildings()
                const used = demand.taken.currentValue;
                const needed = output * multiplier / building.efficiency.currentValue;
                if (!isSettling(demand, used, needed, 1e-2, 0.02, progress)) {
                    report({
                        check: used < needed ? 'output without input' : 'input without output', severity: 'error',
                        about: `${resource.name} for the ${nameOf(game, settlement)}${building.id}`, actual: used, expected: needed,
                        explanation: `For an output of ${output.toFixed(2)} ${building.outputResource.name}.`,
                    });
                }
            }
        }
    }
}

/** Buying something and selling it again should not make money. */
export function checkPrices(game, found, report) {
    for (const settlement of game.settlements) {
        for (const { resource, marketSellPrice, marketBuyPrice } of settlement.market.marketResources) {
            const about = `${nameOf(game, settlement)}selling price of ${resource.name}`;
            const [sellPrice, buyPrice] = [marketSellPrice.currentValue, marketBuyPrice.currentValue];
            if (sellPrice < 0) report({ check: 'prices', severity: 'error', about, actual: sellPrice, expected: 'at least 0' });
            if (sellPrice > buyPrice * 1.001) report({ check: 'prices', severity: 'warning', about, actual: sellPrice, expected: `at most the buying price, ${buyPrice}` });
        }
    }
}

/** If the clock is stopped, there must be something the player can do about it. */
export function checkClock(game, found, report) {
    const { forceStops } = game.gameClock;
    const events = [...game.settlements.flatMap(settlement => settlement.settlementEvents), ...game.globalEvents];
    const hasTodo = reason => {
        const { playerCharacter } = game;
        if (game.isGameOver) return true;
        if (playerCharacter._traitsForceStopReason === reason) return Object.values(playerCharacter.traitGroups).some(({ trait }) => !trait);
        if (playerCharacter.faction.timerMessage === reason) return playerCharacter.faction.tentativelyChanged;
        return events.some(event => reason === 'Event: ' + event.name && (event.occurrence.battle || (event.isActive() && event.getEventChoices().length > 0)));
    };
    for (const reason of new Set(forceStops)) {
        const count = forceStops.filter(other => other === reason).length;
        if (count > 1) report({ check: 'stuck clock', severity: 'error', about: `clock stopped by "${reason}"`, actual: `${count} times`, expected: 'once', explanation: 'Resolving it only takes away one of them.' });
        if (!hasTodo(reason)) report({ check: 'stuck clock', severity: 'error', about: 'clock', actual: `stopped by "${reason}"`, expected: 'something that the player can do about it' });
    }
    for (const event of events) {
        const needsAnswer = event.forcePause && event.isActive() && !event.appliedChoice && !game.isGameOver;
        if (needsAnswer && !forceStops.includes('Event: ' + event.name)) {
            report({ check: 'stuck clock', severity: 'warning', about: `${event.name}, which waits for a choice`, actual: 'not stopping the clock', expected: 'stopping it' });
        }
    }
}

export const STATE_CHECKS = [
    checkNumbers, checkVariables, checkTooltips, checkPopulation, checkArmy, checkStorages, checkBuildings, checkRecipes,
    checkPrices, checkClock,
];
