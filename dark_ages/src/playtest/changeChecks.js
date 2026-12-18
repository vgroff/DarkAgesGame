/**
 * Checks on what a day or an action changed, compared with a snapshot from just before it.
 */
import { Cumulator } from '../game_logic/UIUtils';
import { MilitaryUnits } from '../game_logic/settlement/military';
import { Resources } from '../game_logic/settlement/resource';
import { isClose } from './problem';
import { describeVariable } from './variablePaths';

export const NEW_NUMBERS = 'It already used numbers of the new day: ';
export const POPULATION_FIRST = 'The population changed first';
export const GROWTH_TOO = 'The difference is the growth of that day';
export const NO_SPACE = 'The storage is full, so the rest is lost';

const getTreasuries = game => [...new Set(game.settlements.map(settlement => settlement.leader.faction.treasury))];
const readModifiers = ({ modifiers }) => ({ supplies: modifiers.filter(({ variable }) => variable).map(({ variable }) => ({ variable, amount: variable.currentValue })) });
const sum = flows => flows.reduce((total, { amount }) => total + amount, 0);

/** The goods that go in and out of a storage today. */
function readFlows(settlement, storage) {
    const marketResource = settlement.market.marketResources.find(({ resource }) => resource === storage.resource);
    return {
        supplies: storage.supply.variable.modifiers.map(({ variable }) => ({ variable, amount: variable.currentValue })),
        demands: [
            ...storage.demands.map(({ amount, taken }) => ({ variable: amount, amount: taken.currentValue })),
            // Building costs that the stock couldn't pay, paid from what is added today (ResourceStorage.payToday)
            // What is not paid by the end of the day stays owed (unpaidAtTheEnd, set just before banking)
            ...(storage.owedToday.currentValue > 0 ? [{ variable: storage.owedToday, amount: storage.owedToday.currentValue - storage.unpaidAtTheEnd }] : []),
        ],
        space: storage.resource.storageMultiplier ? storage.totalStorage.currentValue : Infinity,
        ...(marketResource && {
            trade: marketResource.netIncome.currentValue,
            sold: marketResource.actualSellAmount.currentValue,
            overflowSold: marketResource.overflowSold.currentValue,
            overflowLost: marketResource.overflowLost.currentValue,
            sellPrice: marketResource.marketSellPrice.currentValue,
            tradeLimit: settlement.market.tradeLimit.currentValue,
        }),
    };
}

/**
 * Writes down what each storage and treasury does at the moment it goes to the next day, because the numbers have
 * changed again by the time the whole day change is over. It wraps aggregate() on the Cumulators of this game.
 */
export class BankingRecorder {
    constructor(game) {
        this.game = game;
        this.watched = new Map(); // Cumulator -> function that reads what goes in and out
        this.bankings = new Map(); // Cumulator -> { from, to, and the flows if it is a storage }
        this.oneOffs = new Map(); // Cumulator of a storage or treasury -> total of the one-off changes since start()
        this.wrapped = []; // { object, key }, to undo it
        this.attach();
    }
    /** Again after a day, as a rebellion makes new Variables. */
    attach() {
        for (const settlement of this.game.settlements) {
            settlement.resourceStorages.filter(({ cumulates }) => cumulates)
                .forEach(storage => {
                    this._watch(storage.amount, () => readFlows(settlement, storage));
                    this._watchOneOffs(storage, ['oneOffDemand', 'oneOffSupply'], storage.amount);
                });
            this._watch(settlement.populationSizeInternal);
            this._watch(settlement.totalRebellionSupport);
        }
        for (const { leader: { faction } } of this.game.settlements) {
            this._watch(faction.treasury);
            this._watchOneOffs(faction, ['addToTreasury'], faction.treasury);
        }
    }
    /** Adds up what these methods of the object do to the Cumulator. */
    _watchOneOffs(object, keys, variable) {
        if (this.oneOffs.has(variable)) return;
        this.oneOffs.set(variable, 0);
        for (const key of keys) {
            const method = object[key];
            object[key] = (...args) => {
                const start = variable.baseValue;
                const result = method.apply(object, args);
                this.oneOffs.set(variable, this.oneOffs.get(variable) + variable.baseValue - start);
                return result;
            };
            this.wrapped.push({ object, key });
        }
    }
    _watch(variable, readExtra = () => readModifiers(variable)) {
        if (this.watched.has(variable)) return;
        this.watched.set(variable, readExtra);
        variable.aggregate = (...args) => {
            const entry = { from: variable.baseValue, ...readExtra() };
            Cumulator.prototype.aggregate.apply(variable, args);
            // valueAtTurnStart, as the base value may already have changed again by what this sets off, e.g. a rebellion
            this.bankings.set(variable, { ...entry, to: variable.valueAtTurnStart });
        };
    }
    /** Call this just before the next day. */
    start() {
        this.evening = new Map([...this.watched].map(([variable, readExtra]) => [variable, readExtra()]));
        this.bankings = new Map();
        this.oneOffs.forEach((_, variable) => this.oneOffs.set(variable, 0));
    }
    detach() {
        this.wrapped.forEach(({ object, key }) => { delete object[key]; });
        this.wrapped = [];
        this.watched.forEach((_, variable) => { delete variable.aggregate; });
        this.watched.clear();
    }
}

/** What the change checks need to compare with later. `found` comes from findVariablesAndModifiers(). */
export function takeSnapshot(game, { variables }) {
    return {
        day: game.gameClock.currentValue,
        isStopped: game.gameClock.isForceStopped(),
        values: new Map(variables.map(variable => [variable, { base: variable.baseValue, current: variable.currentValue }])),
        other: readOtherState(game),
        messageCount: game.messageLog.length,
        owed: new Map(game.settlements[0].resourceStorages.map(storage => [storage.amount, storage.owedToday.currentValue])),
    };
}

/** State that isn't in Variables, as { description: value } */
function readOtherState(game) {
    const state = { 'clock stops': game.gameClock.forceStops.join(', '), 'unread messages': game.gameMessages.length };
    for (const settlement of game.settlements) {
        settlement.getBuildings().forEach((building, i) => {
            state[`${building.name} (building ${i} of ${settlement.name})`] = `${building.displayName}, upgrade ${building.currentUpgradeIndex}, `
                + `${building.unlocked ? 'unlocked' : 'locked'}, makes ${building.outputResource ? building.outputResource.name : 'nothing'}`;
        });
        state[`auto-assign in ${settlement.name}`] = Boolean(settlement.autoManageUnemployed);
        settlement.settlementEvents.forEach(({ name, read, occurrence: { chosen, battle } }) => {
            state[name] = `${read ? 'read' : 'unread'}, chosen: ${chosen ? chosen.name : 'nothing'}, ${battle ? `battle in round ${battle.round}, ${battle.ended ? 'ended' : 'going on'}` : 'no battle'}`;
        });
        state[`leader of ${settlement.name}`] = settlement.leader.name;
        state[`name of settlement ${game.settlements.indexOf(settlement) + 1}`] = settlement.name;
    }
    const { faction, traits } = game.playerCharacter;
    state.traits = traits.map(({ name }) => name).join(', ');
    state.faction = faction.name;
    state.privileges = faction.privileges.map(({ num }) => num).join(', ');
    state.research = Object.values(faction.researchTree).flat().filter(({ researched }) => researched).map(({ name }) => name).join(', ');
    state['trade agreements'] = game.tradeAgreements.length;
    return state;
}

// ─── A day ────────────────────────────────────────────────────────────────────

export function checkDayChange(game, before, recorder, report) {
    const day = game.gameClock.currentValue;
    const expectedDay = before.day + (before.isStopped ? 0 : 1);
    if (day !== expectedDay) report({ check: 'clock', severity: 'error', about: 'day', actual: day, expected: expectedDay });
    if (before.isStopped) return;
    const populationChanges = game.settlements.map(({ populationSizeInternal }) => recorder.bankings.get(populationSizeInternal))
        .filter(banking => banking && !isClose(banking.from, banking.to, 0, 1e-6)).map(({ from, to }) => `from ${from.toFixed(2)} to ${to.toFixed(2)}`);
    const populationText = populationChanges.length > 0 ? ` ${POPULATION_FIRST}, ${populationChanges.join(' and ')}.` : '';
    for (const variable of recorder.watched.keys()) {
        const banking = recorder.bankings.get(variable);
        const shown = before.values.get(variable);
        if (!shown) continue; // Made today
        if (!banking) {
            report({ check: 'day change', severity: 'error', about: describeVariable(game, variable), actual: 'not updated', expected: 'updated once a day' });
        } else if (!isClose(banking.to, shown.current, 2e-3, 0.01)) {
            report({
                check: 'day change', severity: 'warning', about: describeVariable(game, variable), actual: banking.to, expected: shown.current,
                explanation: `${describeCause(game, banking, recorder.evening.get(variable), shown.base)} The evening before, it showed ${shown.base.toFixed(2)} changing to ${shown.current.toFixed(2)}.${populationText}`,
            });
        }
    }
    for (const [variable, oneOffs] of recorder.oneOffs) {
        const banking = recorder.bankings.get(variable);
        const shown = before.values.get(variable);
        if (!shown || !banking) continue;
        const actual = variable.baseValue - shown.base;
        const expected = banking.to - banking.from + oneOffs;
        if (!isClose(actual, expected, 2e-3, 0.01)) {
            report({
                check: 'unexplained change', severity: 'error', about: describeVariable(game, variable), actual, expected,
                explanation: `${(banking.to - banking.from).toFixed(2)} by the normal change of the day, and ${oneOffs.toFixed(2)} by one-off changes.`,
            });
        }
    }
    game.settlements.forEach(settlement => checkGoodsOfTheDay(game, settlement, recorder.bankings, report));
    checkMoneyOfTheDay(game, recorder.bankings, report);
}

/** Which goods that go in and out were already different from the evening before when it was added up, largest first. */
function describeCause(game, { from, supplies = [], demands = [] }, evening, eveningStock) {
    const compare = (flows, eveningFlows = [], verb) => flows.map(({ variable, amount }) => {
        const old = (eveningFlows.find(flow => flow.variable === variable) || { amount: 0 }).amount;
        return { difference: Math.abs(amount - old), text: `${describeVariable(game, variable)} ${verb} ${amount.toFixed(2)} instead of ${old.toFixed(2)}` };
    });
    const changes = [
        { difference: Math.abs(from - eveningStock), text: `a one-off change of ${(from - eveningStock).toFixed(2)} came first` },
        ...compare(supplies, evening.supplies, 'gave'), ...compare(demands, evening.demands, 'took'),
    ].filter(({ difference }) => difference > 5e-3).sort((a, b) => b.difference - a.difference).slice(0, 3);
    return changes.length > 0 ? `${NEW_NUMBERS}${changes.map(({ text }) => text).join(', ')}.` : 'Nothing that goes in or out explains it.';
}

/** Stock changes by exactly what goes in and out, and each building really used the inputs for the output that arrived. */
function checkGoodsOfTheDay(game, settlement, bankings, report) {
    const prefix = settlement === game.settlements[0] ? '' : `${settlement.name}/`;
    const getBanking = resource => bankings.get(settlement.resourceStorages.find(storage => storage.resource === resource).amount);
    for (const { resource, amount } of settlement.resourceStorages) {
        const banking = bankings.get(amount);
        if (!banking) continue;
        const { from, to, supplies, demands, space } = banking;
        const total = from + sum(supplies) - sum(demands);
        const expected = Math.min(space, total);
        if (!isClose(to, expected, 2e-3, 0.02)) {
            report({
                check: 'goods conservation', severity: 'error', about: `${prefix}${resource.name} at the end of the day`, actual: to, expected,
                explanation: `Started with ${from.toFixed(2)}, ${sum(supplies).toFixed(2)} made or bought, ${sum(demands).toFixed(2)} used or sold, space for ${space}.`,
            });
        }
        if (banking.tradeLimit !== undefined) checkOverflow(`${prefix}${resource.name}`, banking, Math.max(0, total - space), report);
    }
    for (const building of settlement.resourceBuildings) {
        const output = getBanking(building.outputResource);
        const arrived = output && output.supplies.find(({ variable }) => variable === building.totalProduction);
        if (!arrived) continue; // Not something that is stored
        for (const { resource, multiplier } of building.inputResources) {
            const input = getBanking(resource);
            const taken = input && input.demands.find(({ variable }) => variable.owner === building);
            if (!taken) continue;
            const needed = arrived.amount * multiplier / building.efficiency.currentValue;
            if (!isClose(taken.amount, needed, 1e-2, 0.02)) {
                report({
                    check: taken.amount < needed ? 'output without input' : 'input without output', severity: 'error',
                    about: `${resource.name} used up by the ${prefix}${building.id} at the end of the day`, actual: taken.amount, expected: needed,
                    explanation: `${arrived.amount.toFixed(2)} ${building.outputResource.name} arrived in the storage.`,
                });
            }
        }
    }
}

/** What doesn't fit is sold, as far as the trade limit allows, and the rest is lost. */
function checkOverflow(about, { sold, overflowSold, overflowLost, tradeLimit }, overflow, report) {
    const expected = Math.min(overflow, Math.max(0, tradeLimit - sold));
    const explanation = `${overflow.toFixed(2)} did not fit, and ${sold.toFixed(2)} of the trade limit of ${tradeLimit.toFixed(2)} was used already.`;
    if (!isClose(overflowSold, expected, 2e-3, 0.02)) {
        report({ check: 'overflow', severity: 'error', about: `overflow of ${about} that was sold`, actual: overflowSold, expected, explanation });
    }
    if (!isClose(overflowLost, overflow - expected, 2e-3, 0.02)) {
        report({ check: 'overflow', severity: 'error', about: `overflow of ${about} that was lost`, actual: overflowLost, expected: overflow - expected, explanation });
    }
}

/** The treasury gets the money for the goods that were really traded, or sold because they didn't fit. */
function checkMoneyOfTheDay(game, bankings, report) {
    for (const treasury of getTreasuries(game)) {
        const banking = bankings.get(treasury);
        if (!banking) continue;
        const settlements = game.settlements.filter(settlement => settlement.leader.faction.treasury === treasury);
        let expected = 0;
        for (const storage of settlements.flatMap(settlement => settlement.resourceStorages)) {
            const flows = bankings.get(storage.amount);
            if (flows && flows.tradeLimit !== undefined) expected += flows.trade + flows.overflowSold * flows.sellPrice;
        }
        const actual = banking.to - banking.from;
        if (!isClose(actual, expected, 1e-2, 0.05)) {
            report({
                check: 'money conservation', severity: 'error', about: `income of ${describeVariable(game, treasury)}`, actual, expected,
                explanation: 'Expected is what the goods that left or arrived that day were worth.',
            });
        }
    }
}

// ─── An action ────────────────────────────────────────────────────────────────

/** Costs and gains in the texts of a button, as { name: change } with names such as "wood", "gold" or "population". */
export function readPromisedChanges(lines) {
    const changes = {};
    const add = (name, change) => { changes[name] = (changes[name] || 0) + change; };
    for (const line of lines.map(line => String(line).trim())) {
        const cost = line.match(/^(?:Costs|Need) ([\d.]+) ([^,(]+)/); // Not "(3 of it from what is added today)"
        if (cost) add(cost[2].trim(), -Number(cost[1]));
        const goldCost = line.match(/costs ([\d.]+) gold/);
        if (goldCost) add('gold', -Number(goldCost[1]));
        const goldGain = line.match(/gain ~?([\d.]+) gold/);
        if (goldGain) add('gold', Number(goldGain[1]));
        const population = line.match(/^(Increase|Decrease) population of the settlement by ([\d.]+)/);
        if (population) add('population', (population[1] === 'Decrease' ? -1 : 1) * Number(population[2]));
        // Less what is used today, so only known afterwards: null means that it may change by an unknown amount
        const destroyed = line.match(/^Destroys the stock of ([^:]+):/);
        if (destroyed) changes[destroyed[1]] = null;
    }
    return changes;
}

/**
 * @param {object} before the snapshot
 * @param {object} action
 * @param {string} action.name
 * @param {boolean} action.isAllowed whether the player may do this now. If not, it should change nothing
 * @param {object} [action.changes] what it should do to the stock of the first settlement, "gold" and "population", as
 * { name: change }. Everything that isn't mentioned should stay the same. Leave it out if it can't be known.
 */
export function checkAction(game, before, action, found, report) {
    if (!action.isAllowed) {
        const difference = findDifference(game, before, found);
        if (difference) {
            report({
                check: 'refused action', severity: 'error', about: `${difference.about} after "${action.name}"`, actual: difference.actual, expected: difference.expected,
                explanation: 'That is not allowed now, so it should change nothing.',
            });
        }
        return;
    }
    if (!findDifference(game, before, found)) {
        report({ check: 'action without effect', severity: 'warning', about: `"${action.name}"`, actual: 'no change', expected: 'a change, or a reason why it is not allowed' });
    }
    if (action.changes) checkPromisedChanges(game, before, action, report);
}

/** Says so if the growth of the population that day explains the difference. */
export const describeGrowth = (difference, growth) => (
    growth !== 0 && isClose(difference, growth, 1e-2, 5e-3) ? ` ${GROWTH_TOO}, ${growth.toFixed(2)}.` : ''
);

/** Soldiers that had to hand in their weapons say so in the message log (Army.disarmSurplus), not in the text of what caused it */
export function addDisarmed(changes, messages) {
    const told = { ...changes };
    const add = (name, change) => { if (told[name] !== null) told[name] = (told[name] || 0) + change; };
    for (const { text } of messages) {
        const units = text.match(/handed in their weapons \(([^)]+)\)/);
        if (!units) continue;
        for (const [, count, unitName] of units[1].matchAll(/(\d+) ([^,]+)/g)) {
            const { resourceName, amount } = MilitaryUnits.weaponCosts[unitName];
            add(unitName, -Number(count));
            add(Resources[resourceName].name, Number(count) * amount);
        }
    }
    return told;
}

function checkPromisedChanges(game, before, { name: actionName, changes: textChanges }, report) {
    const [settlement] = game.settlements;
    const changes = addDisarmed(textChanges, game.messageLog.slice(before.messageCount));
    const stocks = new Map([
        ...settlement.resourceStorages.filter(({ cumulates }) => cumulates).map(({ resource, amount }) => [resource.name, amount]),
        ['gold', game.treasury],
        ['population', settlement.populationSizeInternal],
    ]);
    for (const [name, variable] of stocks) {
        if (changes[name] === null) continue; // The text says that it changes, but not exactly how much
        const { base, current } = before.values.get(variable);
        // A building cost that the stock can't pay is owed, and paid from what is added today (ResourceStorage.payToday)
        const owedNow = settlement.resourceStorages.find(storage => storage.amount === variable);
        const owed = owedNow ? owedNow.owedToday.currentValue - (before.owed.get(variable) || 0) : 0;
        const actual = variable.baseValue - base - owed;
        const promised = changes[name] || 0;
        const growth = name === 'population' ? current - base : 0;
        if (!isClose(actual, promised, 1e-3, 5e-3)) {
            const isFull = actual < promised && variable.max && isClose(variable.baseValue, variable.max.currentValue);
            report({
                check: 'promised cost', severity: 'text', about: `change of ${name} by "${actionName}"`, actual, expected: promised,
                explanation: (promised === 0 ? 'No text mentions it.' : 'According to the text.') + (isFull ? ` ${NO_SPACE}.` : '') + describeGrowth(actual - promised, growth),
            });
        }
    }
    Object.keys(changes).filter(name => !stocks.has(name)).forEach(name => report({
        check: 'promised cost', severity: 'text', about: `"${actionName}"`, actual: `a change of ${name}`, expected: 'something that exists',
    }));
}

/** The first thing that is different from the snapshot, or null. */
function findDifference(game, before, { variables }) {
    const other = readOtherState(game);
    const key = Object.keys(before.other).find(key => before.other[key] !== other[key]);
    if (key) return { about: key, actual: other[key], expected: before.other[key] };
    const changed = variables.find(variable => {
        const start = before.values.get(variable);
        return start && !(isClose(start.base, variable.baseValue) && isClose(start.current, variable.currentValue));
    });
    return changed
        ? { about: describeVariable(game, changed), actual: changed.currentValue, expected: before.values.get(changed).current }
        : null;
}
