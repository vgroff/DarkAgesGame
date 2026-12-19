/**
 * Measures the progress of a game of the command line: GDP, army and research, at the same days for every game, so
 * that runs and testers can be compared (plans/playtesting/design.md, "Measuring progress"). Not part of the game, and
 * not shown to the player during a game. The command is measure.js.
 *
 * The game is played again from its file, one day at a time. The flows of a day (what was made and used) are read
 * just before the storages bank them, so they are exactly what went into the stock.
 */
import { Session } from '../cli/session';
import { bankingOrder } from '../game_logic/settlement/allocation';
import { Resources } from '../game_logic/settlement/resource';
import { roundNumber } from '../game_logic/utils';
import { prepareMove } from './moves';

/** Days over which the GDP and labour per day are averaged: a year, as production changes with the seasons */
export const AVERAGE_OVER_DAYS = 12;

export const DEFINITIONS = [
    'Day: days passed since the start (12 days are a year). The numbers are those of the start of that day; the last row is the game as it was left.',
    'GDP/day: value added per day, averaged over the last 12 days: the value of all goods made by the buildings, minus the value of the goods they used up to make them (wood burnt in the charcoal kiln, food in the brewery...). Valued at the market\'s ideal prices of that day (the price before the buy/sell spread). Labour time, research, housing, entertainment, religion and roads have no market price, so they are not in it; the goods used to make those (e.g. by the tavern) count as used by the people, not subtracted.',
    'GDP total: GDP summed over every day so far.',
    'GDP/person: GDP/day divided by the population now.',
    'Labour/day: labour time made per day (construction site), averaged over the last 12 days. Not in GDP.',
    'Research: research made since the start (the starting stock not counted), whether spent or not. Bought: research items bought so far.',
    'Army: army strength now (as in the army screen); peak: the highest it has been at the start of a day so far.',
    'Happiness, health, support (popular support), treasury: as in the game now. Lost: the settlement rebelled and is no longer yours (from then on it adds nothing).',
];

const isNamed = (resource, { name }) => resource.name === name;

/**
 * The value added of one day in a settlement, from its buildings' Variables: their production (`totalProduction`) and
 * the inputs that the allocation gave them (`taken`), at the market's ideal prices.
 */
export function measureDay(settlement) {
    const priceOf = resource => {
        const marketResource = settlement.market.find(resource);
        return marketResource ? marketResource.idealPrice : null;
    };
    const day = { gdp: 0, outputValue: 0, inputValue: 0, labour: 0, research: 0, made: {}, used: {} };
    for (const building of settlement.resourceBuildings) {
        const output = building.outputResource;
        const made = building.totalProduction.currentValue;
        if (isNamed(output, Resources.labourTime)) day.labour += made;
        if (isNamed(output, Resources.research)) day.research += made;
        const price = priceOf(output);
        if (price === null) continue; // No market price: its inputs are used by the people, like food on the table
        if (made !== 0) day.made[output.name] = (day.made[output.name] || 0) + made;
        day.outputValue += made * price;
        for (const need of building.resourceUser.needs) {
            const inputPrice = priceOf(need.storage.resource);
            const used = need.taken.currentValue;
            if (inputPrice === null || used === 0) continue;
            day.used[need.storage.resource.name] = (day.used[need.storage.resource.name] || 0) + used;
            day.inputValue += used * inputPrice;
        }
    }
    day.gdp = day.outputValue - day.inputValue;
    return day;
}

const getResearched = game => Object.values(game.playerCharacter.faction.researchTree).flat().filter(({ researched }) => researched);

/** Follows a game day by day: call afterTick() after each tick, and finish() at the end. */
export class ProgressMeasurer {
    constructor(game, { every = 60 } = {}) {
        this.game = game;
        this.settlement = game.settlements[0];
        this.every = every;
        this.days = []; // The flows of each day, by the day on which they happened
        this.checkpoints = [];
        this.researchBought = []; // { name, day }
        this.alreadyResearched = new Set(getResearched(game)); // At the start: not bought
        this.armyPeak = this.settlement.armyStrength.currentValue;
        // When sharing has stopped and before the storages bank: the flows of the day that ends
        this.subscription = game.gameClock.subscribe(() => {
            this.recordDay(game.gameClock.currentValue - 1);
            return true;
        }, (bankingOrder.stopSharing + bankingOrder.storages) / 2, 'measuring progress');
    }
    detach() {
        this.game.gameClock.unsubscribe(this.subscription);
    }
    isLost() {
        return !this.game.playerCharacter.settlements.includes(this.settlement);
    }
    recordDay(day) {
        this.days[day] = this.isLost() ? { gdp: 0, outputValue: 0, inputValue: 0, labour: 0, research: 0, made: {}, used: {} } : measureDay(this.settlement);
        this.findResearchBought(day);
    }
    findResearchBought(day) {
        for (const research of getResearched(this.game)) {
            if (this.alreadyResearched.has(research)) continue;
            this.alreadyResearched.add(research);
            this.researchBought.push({ name: research.name, day });
        }
    }
    afterTick() {
        const day = this.game.gameClock.currentValue;
        this.armyPeak = Math.max(this.armyPeak, this.settlement.armyStrength.currentValue);
        if (day % this.every === 0) this.addCheckpoint(day);
    }
    /** The game as it was left: the moves of its last day are done, but that day isn't over */
    finish() {
        const day = this.game.gameClock.currentValue;
        this.findResearchBought(day);
        this.armyPeak = Math.max(this.armyPeak, this.settlement.armyStrength.currentValue);
        this.checkpoints = this.checkpoints.filter(checkpoint => checkpoint.day !== day);
        this.addCheckpoint(day, true);
    }
    addCheckpoint(day, isEnd = false) {
        const { settlement, game } = this;
        const days = this.days.slice(0, day).filter(Boolean);
        const last = days.slice(-AVERAGE_OVER_DAYS);
        const sum = (list, key) => list.reduce((total, flows) => total + flows[key], 0);
        const average = key => (last.length === 0 ? 0 : sum(last, key) / last.length);
        const population = settlement.populationSizeExternal.currentValue;
        const gdpPerDay = average('gdp');
        this.checkpoints.push({
            day,
            isEnd,
            population,
            gdpPerDay,
            gdpTotal: sum(days, 'gdp'),
            gdpPerPerson: population > 0 ? gdpPerDay / population : 0,
            gdpLastDay: last.length > 0 ? last[last.length - 1].gdp : 0,
            labourPerDay: average('labour'),
            labourTotal: sum(days, 'labour'),
            researchEarned: sum(days, 'research'),
            researchBought: this.researchBought.filter(bought => bought.day < day || (isEnd && bought.day === day)).map(({ name, day: when }) => ({ name, day: when })),
            army: settlement.armyStrength.currentValue,
            armyPeak: this.armyPeak,
            happiness: settlement.happiness.currentValue,
            health: settlement.health.currentValue,
            support: settlement.support.currentValue,
            treasury: game.treasury.currentValue,
            lost: this.isLost(),
        });
    }
}

/**
 * Plays the game of a file of the command line again and measures it. If the game has changed since, so that the
 * replay fails, the result goes as far as it got, with the error. Moves that were refused when played but are allowed
 * now (or the other way round) are listed as `differences`: the replay is then probably not the game that was played.
 */
export function measureGameFile(file, { every = 60, name = '' } = {}) {
    const session = new Session({ ...file, steps: [], day: 0, checks: false });
    const { game } = session;
    const measurer = new ProgressMeasurer(game, { every });
    const differences = [];
    let error = null;
    const tickUntil = day => {
        while (game.gameClock.currentValue < day) {
            session.tickUntil(game.gameClock.currentValue + 1);
            measurer.afterTick();
        }
    };
    try {
        file.steps.forEach((step, i) => {
            tickUntil(step.day);
            const move = prepareMove(game, step.move);
            const what = `move ${i + 1} (day ${step.day}: ${step.command || JSON.stringify(step.move)})`;
            if (!move) throw Error(`${what} can't be done again`);
            if (move.isAllowed === Boolean(step.refused)) {
                differences.push(`${what} was ${step.refused ? 'refused' : 'allowed'} when played, but is ${move.isAllowed ? 'allowed' : `refused now (${move.reason})`}`);
            }
            session.inGame(move.run);
            session.afterStep();
        });
        tickUntil(file.day);
    } catch (caught) {
        error = `The replay stopped on day ${game.gameClock.currentValue}: ${caught.message}`;
    }
    measurer.finish();
    measurer.detach();
    session.close();
    return {
        name,
        seed: file.setup.gameSeed,
        terrain: file.setup.changes && file.setup.changes.playerTerrain,
        gameVersion: file.gameVersion,
        daysInFile: file.day,
        daysReplayed: measurer.checkpoints[measurer.checkpoints.length - 1].day,
        error,
        differences,
        checkpoints: measurer.checkpoints,
        researchBought: measurer.researchBought,
    };
}

// ─── Text ─────────────────────────────────────────────────────────────────────

const COLUMNS = [
    ['Day', c => `${c.day}${c.isEnd ? ' end' : ''}`],
    ['Pop', c => roundNumber(c.population, 1)],
    ['GDP/day', c => roundNumber(c.gdpPerDay, 2)],
    ['GDP total', c => roundNumber(c.gdpTotal, 1)],
    ['GDP/person', c => roundNumber(c.gdpPerPerson, 3)],
    ['Labour/day', c => roundNumber(c.labourPerDay, 2)],
    ['Research', c => roundNumber(c.researchEarned, 1)],
    ['Bought', c => c.researchBought.length],
    ['Army', c => roundNumber(c.army, 1)],
    ['Peak', c => roundNumber(c.armyPeak, 1)],
    ['Happy', c => roundNumber(c.happiness, 2)],
    ['Health', c => roundNumber(c.health, 2)],
    ['Support', c => roundNumber(c.support, 2)],
    ['Gold', c => roundNumber(c.treasury, 1)],
    ['Lost', c => (c.lost ? 'yes' : '')],
];

/** Rows of cells as a table with aligned columns */
export function formatTable(header, rows) {
    const cells = [header, ...rows].map(row => row.map(String));
    const widths = header.map((_, i) => Math.max(...cells.map(row => row[i].length)));
    return cells.map(row => row.map((cell, i) => (i === 0 ? cell.padEnd(widths[i]) : cell.padStart(widths[i]))).join('  ').trimEnd()).join('\n');
}

export function formatGame(result) {
    const lines = [`=== ${result.name} (seed ${result.seed}, ${result.terrain || '?'}, ${result.daysInFile} days, played on version ${result.gameVersion || '?'}) ===`];
    if (result.error) lines.push(`REPLAY FAILED, measured up to day ${result.daysReplayed}: ${result.error}`);
    if (result.differences.length > 0) {
        lines.push(`REPLAY DIFFERS from the game that was played (the game has changed since): ${result.differences.length} move(s), first:`);
        result.differences.slice(0, 3).forEach(difference => lines.push(`  ${difference}`));
    }
    lines.push(formatTable(COLUMNS.map(([title]) => title), result.checkpoints.map(checkpoint => COLUMNS.map(([, cell]) => cell(checkpoint)))));
    const bought = result.researchBought.map(({ name, day }) => `${name} (day ${day})`).join(', ');
    lines.push(`Research bought: ${bought || 'nothing'}`);
    return lines.join('\n');
}

/** The measures that are compared between games: higher is better */
const COMPARED = [
    ['GDP/day', 'gdpPerDay', 2],
    ['GDP total', 'gdpTotal', 1],
    ['Research', 'researchEarned', 1],
    ['Army', 'army', 1],
    ['Pop', 'population', 0],
];

/** For each day that more than one game reached: each game's measures with their rank (1 is the highest) */
export function formatComparison(results) {
    const days = [...new Set(results.flatMap(({ checkpoints }) => checkpoints.filter(({ isEnd }) => !isEnd).map(({ day }) => day)))].sort((a, b) => a - b);
    const parts = ['=== Comparison: value (rank) at the same days ==='];
    for (const day of days) {
        const games = results.map(result => ({ result, checkpoint: result.checkpoints.find(c => c.day === day && !c.isEnd) || result.checkpoints.find(c => c.day === day) }))
            .filter(({ checkpoint }) => checkpoint);
        if (games.length < 2) continue;
        const rows = games.map(({ result, checkpoint }) => [result.name, ...COMPARED.map(([, key, digits]) => {
            // Ranked as shown, so that equal numbers have the same rank
            const rank = 1 + games.filter(other => roundNumber(other.checkpoint[key], digits) > roundNumber(checkpoint[key], digits)).length;
            return `${roundNumber(checkpoint[key], digits)} (${rank})`;
        })]);
        parts.push(`Day ${day}:\n${formatTable(['Game', ...COMPARED.map(([title]) => title)], rows)}`);
    }
    return parts.length > 1 ? parts.join('\n\n') : '';
}

export function formatResults(results) {
    return [
        'What is measured:',
        ...DEFINITIONS.map(line => `- ${line}`),
        '',
        ...results.map(formatGame).join('\n\n').split('\n'),
        ...(results.length > 1 ? ['', formatComparison(results)] : []),
    ].join('\n').trimEnd();
}
