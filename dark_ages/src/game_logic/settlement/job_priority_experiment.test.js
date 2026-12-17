/**
 * job_priority_experiment.test.js
 *
 * Not a normal test: compares versions of Settlement.calculateBuildingJobPriority(), the formula behind the
 * in-game auto-assign (adjustJobs()), by playing the same games with each of them. Skipped unless
 * JOB_PRIORITY_DIR is set. See "Job priority experiment" in ./knowledge.md for how to run it, and
 * plans/playtesting/job_priority_experiment.md for the results.
 *
 *   JOB_PRIORITY_DIR     folder for the results (must exist). One JSON line per game.
 *   JOB_PRIORITY_SHARD   "3/16" runs the fourth of 16 parts, so that parts can run at the same time
 *   JOB_PRIORITY_SEEDS   number of seeds per setup (default 6)
 *   JOB_PRIORITY_MODES   which of the modes below to play, e.g. "auto,player" (default: all)
 *   JOB_PRIORITY_REPORT  set to 1 to play nothing and write report.txt from the results already in the folder
 */

import fs from 'fs';
import path from 'path';
import Game from '../game';
import { HarvestEvent } from '../events';
import { SCENARIOS } from '../scenarios';
import { TRAINING_SCENARIOS } from '../../ai/trainingScenarios';
import { Farm, Housing, Storage } from './building';
import { Resources } from './resource';
import { Settlement } from './settlement';
import { Farmlands, Marshlands, Mountains, NoTerrain, Woodlands } from './terrain';

global.URL.createObjectURL = () => 'blob:mock';
global.URL.revokeObjectURL = () => {};

const { JOB_PRIORITY_DIR: DIR, JOB_PRIORITY_SHARD: SHARD = '0/1', JOB_PRIORITY_REPORT: REPORT } = process.env;
const MODES_TO_PLAY = process.env.JOB_PRIORITY_MODES;
const SEEDS = Number(process.env.JOB_PRIORITY_SEEDS || 6);
const YEARS = 6;
const TICKS = YEARS * 12;

// ─── Versions of the formula ──────────────────────────────────────────────────

const originalPriority = Settlement.prototype.calculateBuildingJobPriority;

const findStorage = (settlement, resource) => settlement.resourceStorages.find(storage => storage.resource === resource);

/** Is there enough left over, after today's use, for one more worker here? */
function canFeedOneMoreWorker(settlement, building) {
    const output = building.outputResource.productionRatio * building.productivity.currentValue;
    return building.inputResources.every(({ resource, multiplier }) =>
        findStorage(settlement, resource).amount.currentValue >= output * multiplier / building.efficiency.currentValue);
}

const INPUT_FACTORS = {
    // The game's own: satisfied -> 0.1. Note that a building without inputs always counts as satisfied,
    // and one that has inputs but no workers never does (no demand is stored as 0% satisfied).
    current: (priority, building) => priority * (building.minPropDemandSatisfied.currentValue ? 0.1 : 1),
    // The obvious one-character fix
    swapped: (priority, building) => priority * (building.minPropDemandSatisfied.currentValue ? 1 : 0.1),
    none: priority => priority,
    // What seems to be intended: lower the priority (also if it is negative) if a new worker would lack inputs
    lookahead: (priority, building, settlement) => {
        if (canFeedOneMoreWorker(settlement, building)) return priority;
        return priority > 0 ? priority * 0.1 : priority * 10;
    },
};

/** Copy of the game's formula, with the input factor swapped out and optionally the storage property fixed. */
function makePriority(inputFactor, fixStorage) {
    return function (building, i) {
        let priority = -i / 20;
        if (building.totalJobs.currentValue) {
            priority += building.filledJobs.currentValue / building.totalJobs.currentValue;
        }
        const storage = findStorage(this, building.outputResource);
        if (fixStorage && storage.resource.storageMultiplier) {
            priority -= 0.2 * storage.amount.currentValue / storage.resource.storageMultiplier;
        } else {
            priority -= storage.amount.currentValue / this.populationSizeExternal.currentValue;
        }
        const ration = Object.values(this.popDemands).find(demand => demand.resource === building.outputResource);
        priority += ration ? 0.3 : 0;
        priority *= ration ? (priority > 0 ? 1.5 : 0.66) : 1;
        return { building, priority: inputFactor(priority, building, this) };
    };
}

const VARIANTS = {};
for (const [name, inputFactor] of Object.entries(INPUT_FACTORS)) {
    VARIANTS[name] = makePriority(inputFactor, false);
    VARIANTS[`${name}+storage`] = makePriority(inputFactor, true);
}
VARIANTS.current = originalPriority;
const BASELINE = 'current';

// ─── Games to play ────────────────────────────────────────────────────────────

const TERRAINS = [NoTerrain, Farmlands, Woodlands, Marshlands, Mountains].map(terrain => terrain.name);

const scaleValues = (object, factor) =>
    Object.fromEntries(Object.entries(object).map(([key, value]) => [key, Math.max(1, Math.round(value * factor))]));

const advanced = TRAINING_SCENARIOS.find(scenario => scenario.id.includes('_advanced_'));
const { testScenario, newGame } = SCENARIOS;
const common = {
    ...newGame,
    skipTraitSelection: true,
    playerTraits: testScenario.playerTraits,
    eventBanUntilDay: 12,
};

// More jobs than people everywhere, or there would be nothing to choose
const STAGES = {
    // What a new player gets
    early: {
        populations: [25, 37, 45],
        scenario: population => ({ ...common, startingBuildingSizes: { [Housing.name]: Math.ceil(population / 10) } }),
    },
    // testScenario, with everything scaled with the population
    middle: {
        populations: [40, 80, 120],
        scenario: population => ({
            ...common,
            ...testScenario,
            startingTreasury: 50,
            eventBanUntilDay: 12,
            startingArmy: {},
            startingResources: scaleValues(testScenario.startingResources, population / 80),
            startingBuildingSizes: scaleValues(testScenario.startingBuildingSizes, population / 80),
        }),
    },
    // Every building, brick houses and roads, iron tools; from the AI training scenarios
    late: {
        populations: [60, 100, 140],
        scenario: population => ({
            ...common,
            startingTreasury: 50,
            preResearched: advanced.preResearched,
            startingBuildingUpgrades: advanced.startingBuildingUpgrades,
            startingResources: scaleValues({
                ...testScenario.startingResources, [Resources.stoneBricks.name]: 200, [Resources.beer.name]: 100,
            }, population / 80),
            startingBuildingSizes: {
                ...scaleValues(advanced.startingBuildingSizes, population / 80),
                [Housing.name]: Math.ceil(population / 10),
                [Storage.name]: Math.round(population / 16),
            },
        }),
    },
};

/** How the auto-assign is used */
const MODES = {
    // The "Auto-assign unemployed" box is ticked and the player does nothing else. Workers stay where they are;
    // the formula only picks jobs for new people, and who stops working when people die.
    auto: { onTick: () => {} },
    // The same, with a simple player who spends labour time, wood and research
    player: { onTick: playSimply },
    // Not in the game: everybody is reassigned from scratch at the start of each season. Shows what the formula
    // wants. Slow: placing one worker recalculates a lot.
    reassign: { onTick: (game, settlement) => {
        if (game.gameClock.currentValue % 3 !== 0) return;
        settlement.resourceBuildings.forEach(building => building.setNewFilledJobs(0));
        settlement.adjustJobs();
    } },
};

/** At most one building per day: houses for the homeless, then jobs for the jobless, then one of each kind. */
function playSimply(game, settlement) {
    const { faction } = settlement.leader;
    const research = Object.values(faction.researchTree).flat().filter(item => faction.canResearch(item));
    if (research.length > 0) {
        faction.activateResearch(research.sort((a, b) => a.researchCost - b.researchCost)[0]);
    }
    const buildings = settlement.getBuildings().filter(building => building.unlocked);
    const storages = settlement.resourceStorages;
    buildings.filter(building => building.canUpgrade(storages)).slice(0, 1).forEach(building => building.upgrade(storages));
    const find = name => buildings.filter(building => building.name === name);
    let wanted;
    if (settlement.homeless.currentValue > 0) {
        wanted = find(Housing.name);
    } else if (settlement.totalJobs.variable.currentValue <= settlement.populationSizeExternal.currentValue) {
        wanted = find(Farm.name);
    } else {
        wanted = buildings.filter(building => building.size.currentValue === 0);
    }
    const toBuild = wanted.find(building => building.canBuild(storages));
    if (toBuild) toBuild.build(storages);
}

const SETUPS = [];
for (const mode of MODES_TO_PLAY ? MODES_TO_PLAY.split(',') : Object.keys(MODES)) {
    for (const terrain of TERRAINS) {
        for (const [stage, { populations, scenario }] of Object.entries(STAGES)) {
            for (const population of populations) {
                SETUPS.push({ mode, terrain, stage, population, scenario: {
                    ...scenario(population), playerTerrain: terrain, startingPopulation: population,
                } });
            }
        }
    }
}

// ─── Randomness ───────────────────────────────────────────────────────────────
//
// One shared random stream would break the pairing: as soon as a version makes one event roll differently, every
// later roll changes too. So each event gets its own stream for each day, which depends only on the seed.

let nextRandom = Math.random;

function randomStream(key) {
    let state = 2166136261;
    for (const char of key) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
    return () => { // mulberry32
        state = (state + 0x6D2B79F5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

let currentSeed = 0;
function withStream(key, fn) {
    const previous = nextRandom;
    nextRandom = randomStream(`${currentSeed}/${key}`);
    try {
        return fn();
    } finally {
        nextRandom = previous;
    }
}

function installRandomStreams() {
    Math.random = () => nextRandom();
    let Event = HarvestEvent.prototype;
    while (!Object.prototype.hasOwnProperty.call(Event, 'triggerChecks')) Event = Object.getPrototypeOf(Event);
    const { triggerChecks } = Event;
    Event.triggerChecks = function () {
        return withStream(`${this.name}/${this.timer.currentValue}`, () => triggerChecks.call(this));
    };
}

// ─── Playing ──────────────────────────────────────────────────────────────────

function answerEvents(game) {
    game.settlements.forEach(settlement => settlement.settlementEvents.forEach(event => {
        if (event.isActive() && !event.choiceApplied) {
            const choices = event.getEventChoices();
            if (choices.length > 0) {
                withStream(`${event.name}/choice/${game.gameClock.currentValue}`, () => event.applyChoice(choices[0]));
            }
        }
    }));
    game.gameClock.forceStops = []; // Also continues after a lost settlement, under its new leader
}

const satisfaction = (settlement, resource) => {
    const i = settlement.rationResources.indexOf(resource);
    return settlement.rationsAchieved[i].currentValue / settlement.idealRations[i].currentValue;
};

function readDay(game, settlement) {
    const value = variable => variable.currentValue;
    const sumOver = (items, fn) => items.reduce((total, item) => total + fn(item), 0);
    const priced = fn => sumOver(settlement.resourceStorages.filter(s => settlement.idealPrices[s.resource.name] > 0),
        storage => fn(storage) * settlement.idealPrices[storage.resource.name]);
    return {
        population: value(settlement.populationSizeInternal),
        happiness: value(settlement.happiness),
        health: value(settlement.health),
        support: value(settlement.support),
        homelessness: value(settlement.homelessness),
        food: satisfaction(settlement, Resources.food),
        coal: satisfaction(settlement, Resources.coal),
        beer: satisfaction(settlement, Resources.beer),
        treasury: value(game.treasury),
        stockValue: priced(storage => value(storage.amount)),
        outputValue: priced(storage => value(storage.supply.variable)),
        research: value(findStorage(settlement, Resources.research).supply.variable),
        labourTime: value(findStorage(settlement, Resources.labourTime).supply.variable),
        idle: value(settlement.unemployed),
        withoutInputs: sumOver(settlement.resourceBuildings, b => value(b.filledJobs) * (1 - value(b.minPropDemandSatisfied))),
    };
}

/**
 * adjustJobs() can go on forever: hiring someone can change the population, and so whether anyone is unemployed.
 * In the real game this would freeze the page. Here, stop the game and report it.
 */
const MAX_ROUNDS = 5000;
const trace = [];
function usePriority(priority) {
    let rounds = 0;
    Settlement.prototype.calculateBuildingJobPriority = function (building, i) {
        if (i === 0) {
            rounds += 1;
            if (rounds > MAX_ROUNDS - 6) {
                trace.push({ population: this.populationSizeExternal.currentValue, unemployed: this.unemployed.currentValue,
                    jobs: this.resourceBuildings.map(b => b.filledJobs.currentValue).join(' ') });
            }
            if (rounds > MAX_ROUNDS) throw Error('adjustJobs() never ends');
        }
        return priority.call(this, building, i);
    };
    return () => { rounds = 0; trace.length = 0; };
}

function play({ scenario, mode }, variant, seed) {
    const startDay = usePriority(VARIANTS[variant]);
    currentSeed = seed;
    nextRandom = randomStream(`${seed}/setup`);
    const game = new Game(scenario);
    const settlement = game.settlements[0];
    let rebellions = 0;
    const rebel = settlement.rebel;
    settlement.rebel = function () {
        rebellions += this.rebellionOngoing ? 0 : 1;
        return rebel.call(this);
    };
    settlement.autoManageUnemployed = true;
    settlement.adjustJobs();

    const days = [];
    const jobs = [];
    const names = settlement.resourceBuildings.map(building => building.name);
    const readJobs = () => settlement.resourceBuildings.map(building => building.filledJobs.currentValue);
    const startingJobs = readJobs();
    for (let day = 1; day <= TICKS; day++) {
        answerEvents(game);
        nextRandom = randomStream(`${seed}/day ${day}`);
        startDay();
        try {
            game.gameClock.forceTick();
            answerEvents(game);
            MODES[mode].onTick(game, settlement);
        } catch (error) {
            if (!error.message.includes('never ends')) throw error;
            return { froze: { day, rounds: [...trace] } };
        }
        if (game.gameClock.currentValue !== day) throw Error(`clock is at ${game.gameClock.currentValue}, not ${day}`);
        days.push({ ...readDay(game, settlement), rebellions, lost: Number(rebellions > 0) });
        jobs.push(readJobs());
    }
    game.gameClock.killTimer();
    return { names, startingJobs, jobs, days, events: settlement.settlementEvents.map(event => event.lastTriggered) };
}

// ─── Results ──────────────────────────────────────────────────────────────────

const mean = values => values.reduce((total, value) => total + value, 0) / values.length;

function playAll() {
    const [part, parts] = SHARD.split('/').map(Number);
    const file = path.join(DIR, `games_${MODES_TO_PLAY || 'all'}_${part}_of_${parts}.jsonl`);
    fs.writeFileSync(file, '');
    let i = 0;
    for (const setup of SETUPS) {
        for (let seed = 1; seed <= SEEDS; seed++) {
            if (i++ % parts !== part) continue;
            let baseline;
            const lines = Object.keys(VARIANTS).map(variant => {
                const { mode, terrain, stage, population } = setup;
                const { froze, names, startingJobs, jobs, days, events } = play(setup, variant, seed);
                if (froze) return JSON.stringify({ mode, terrain, stage, population, seed, variant, froze });
                if (variant !== BASELINE && !baseline) return null; // The baseline froze, so there is nothing to compare with
                if (variant === BASELINE) baseline = { startingJobs, jobs };
                const differences = jobs.map((today, day) =>
                    today.reduce((total, n, b) => total + Math.abs(n - baseline.jobs[day][b]), 0) / 2);
                return JSON.stringify({
                    mode, terrain, stage, population, seed, variant, events,
                    years: Array.from({ length: YEARS }, (_, year) => Object.fromEntries(Object.keys(days[0]).map(key =>
                        [key, mean(days.slice(year * 12, (year + 1) * 12).map(day => day[key]))]))),
                    end: days[TICKS - 1],
                    startsDifferently: startingJobs.some((n, b) => n !== baseline.startingJobs[b]),
                    daysDifferent: mean(differences.map(n => (n > 0 ? 1 : 0))),
                    workersMoved: mean(differences), // in different jobs than with the baseline (also counts extra people, by half)
                    startingJobs: Object.fromEntries(names.map((name, b) => [name, startingJobs[b]])),
                    jobs: Object.fromEntries(names.map((name, b) => [name, mean(jobs.map(today => today[b]))])),
                });
            });
            fs.appendFileSync(file, lines.filter(Boolean).join('\n') + '\n');
        }
    }
}

function writeReport() {
    const allGames = fs.readdirSync(DIR).filter(name => name.endsWith('.jsonl'))
        .flatMap(name => fs.readFileSync(path.join(DIR, name), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)));
    const out = [];
    const variants = Object.keys(VARIANTS);
    // Leave out a setup and seed completely if any version froze, so that all averages are over the same games
    const nameOf = game => [game.mode, game.terrain, game.stage, game.population, game.seed].join('/');
    const frozen = allGames.filter(game => game.froze);
    const incomplete = new Set(frozen.map(nameOf));
    const games = allGames.filter(game => !incomplete.has(nameOf(game)));
    out.push(`Left out, because adjustJobs() never ended in at least one version: ${incomplete.size} of ${new Set(allGames.map(nameOf)).size} comparisons`);
    frozen.forEach(game => out.push(`  ${nameOf(game)} with "${game.variant}" on day ${game.froze.day}`));
    const groupBy = (items, key) => items.reduce((groups, item) => {
        (groups[key(item)] = groups[key(item)] || []).push(item);
        return groups;
    }, {});
    const format = x => (x === undefined || Number.isNaN(x) ? '-' : Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(3));
    const table = (title, header, rows) => {
        out.push('', title);
        const all = [header, ...rows].map(row => row.map(cell => (typeof cell === 'string' ? cell : format(cell))));
        const widths = header.map((_, c) => Math.max(...all.map(row => row[c].length)));
        all.forEach(row => out.push(row.map((cell, c) => (c ? cell.padStart(widths[c]) : cell.padEnd(widths[c]))).join('  ')));
    };
    const metrics = Object.keys(games[0].end);
    // Average over the whole game, except that rebellions, treasury and stocks add up, so use the end
    const atEnd = ['rebellions', 'lost', 'treasury', 'stockValue'];
    const readMetric = (game, metric) => (atEnd.includes(metric) ? game.end[metric] : mean(game.years.map(year => year[metric])));
    const setupOf = game => [game.mode, game.terrain, game.stage, game.population].join('/');
    const pairs = groupBy(games, nameOf);
    const find = (key, variant) => pairs[key].find(game => game.variant === variant);

    /** Paired differences with the baseline: one number per setup (averaged over the seeds) */
    const differences = (keys, variant, read) => Object.values(groupBy(keys, key => key.slice(0, key.lastIndexOf('/'))))
        .map(sameSetup => mean(sameSetup.map(key => read(find(key, variant)) - read(find(key, BASELINE)))));
    const sd = values => Math.sqrt(values.reduce((total, v) => total + (v - mean(values)) ** 2, 0) / (values.length - 1));

    const keysWhere = filter => Object.keys(pairs).filter(key => filter(pairs[key][0]));
    for (const mode of Object.keys(MODES)) {
        const keys = keysWhere(game => game.mode === mode);
        if (keys.length === 0) continue;
        table(`=== ${mode}: averages (${keys.length} games each)`, ['metric', ...variants],
            metrics.map(metric => [metric, ...variants.map(variant => mean(keys.map(key => readMetric(find(key, variant), metric))))]));
        table(`=== ${mode}: paired difference with ${BASELINE}: mean [SD between setups] setups up/down`, ['metric', ...variants.slice(1)],
            metrics.map(metric => [metric, ...variants.slice(1).map(variant => {
                const d = differences(keys, variant, game => readMetric(game, metric));
                return `${format(mean(d))} [${format(sd(d))}] ${d.filter(x => x > 1e-6).length}/${d.filter(x => x < -1e-6).length}`;
            })]));
        for (const metric of ['population', 'happiness', 'health', 'food', 'coal', 'lost', 'outputValue']) {
            const groups = TERRAINS.flatMap(terrain => Object.keys(STAGES).map(stage => [terrain, stage]));
            table(`=== ${mode}: ${metric} by terrain and stage`, ['', ...variants], groups.map(([terrain, stage]) => {
                const some = keys.filter(key => pairs[key][0].terrain === terrain && pairs[key][0].stage === stage);
                return [`${terrain} ${stage}`, ...variants.map(variant => mean(some.map(key => readMetric(find(key, variant), metric))))];
            }));
        }
        for (const metric of ['population', 'food', 'coal', 'lost']) {
            const groups = Object.entries(STAGES).flatMap(([stage, { populations }]) => populations.map(n => [stage, n]));
            table(`=== ${mode}: ${metric} by stage and starting population`, ['', ...variants], groups.map(([stage, population]) => {
                const some = keys.filter(key => pairs[key][0].stage === stage && pairs[key][0].population === population);
                return [`${stage} ${population}`, ...variants.map(variant => mean(some.map(key => readMetric(find(key, variant), metric))))];
            }));
        }
        table(`=== ${mode}: population by year`, ['year', ...variants], Array.from({ length: YEARS }, (_, year) =>
            [`${year + 1}`, ...variants.map(variant => mean(keys.map(key => find(key, variant).years[year].population)))]));
        table(`=== ${mode}: how different are the assignments?`, ['', ...variants.slice(1)], [
            ['different at the start', ...variants.slice(1).map(v => mean(keys.map(key => Number(find(key, v).startsDifferently))))],
            ['days with a difference', ...variants.slice(1).map(v => mean(keys.map(key => find(key, v).daysDifferent)))],
            ['workers placed differently', ...variants.slice(1).map(v => mean(keys.map(key => find(key, v).workersMoved)))],
        ]);
        for (const terrain of TERRAINS) {
            for (const stage of Object.keys(STAGES)) {
                const some = keys.filter(key => pairs[key][0].terrain === terrain && pairs[key][0].stage === stage);
                if (some.length === 0) continue;
                const names = Object.keys(pairs[some[0]][0].jobs)
                    .filter(name => variants.some(variant => some.some(key => find(key, variant).jobs[name] > 0)));
                table(`=== ${mode}: average workers, ${terrain} ${stage}`, ['building', ...variants], names.map(name =>
                    [name, ...variants.map(variant => mean(some.map(key => find(key, variant).jobs[name])))]));
            }
        }
    }
    // Do the seeds do anything?
    const baselines = games.filter(game => game.variant === BASELINE);
    const setups = Object.values(groupBy(baselines, setupOf));
    const sameEvents = Object.values(pairs).map(group => mean(group.map(game => {
        const reference = group.find(other => other.variant === BASELINE).events;
        return mean(game.events.map((day, i) => Number(day === reference[i])));
    })));
    out.push('', `Setups where all seeds give the same final population (${BASELINE}): ${setups.filter(group =>
        new Set(group.map(game => game.end.population)).size === 1).length} of ${setups.length}`);
    out.push(`Average SD of the final population between seeds: ${format(mean(setups.map(group => sd(group.map(game => game.end.population)))))}`);
    out.push(`Events whose last day is the same as in the paired ${BASELINE} game: ${format(mean(sameEvents))}`);
    fs.writeFileSync(path.join(DIR, 'report.txt'), out.join('\n') + '\n');
}

/**
 * Who makes the coal when a new village is staffed from scratch, with different amounts of coal in stock?
 * The terrain's own coal building (peat bog or coal mine) needs no wood, unlike the charcoal kiln.
 */
function writeCoalCases() {
    const out = [];
    const stocks = [0, 0.1, 0.2, 0.3, 0.5, 1, 2, 4];
    const write = cells => out.push(cells.map(cell => `${cell}`.padEnd(18)).join(''));
    for (const [terrain, rival] of [[Marshlands.name, 'peat bog'], [Mountains.name, 'coal mine']]) {
        out.push(`${terrain}: workers in charcoal kiln / ${rival} / all others, by coal in stock per person`);
        write(['', ...stocks]);
        for (const variant of Object.keys(VARIANTS)) {
            Settlement.prototype.calculateBuildingJobPriority = VARIANTS[variant];
            const { scenario } = SETUPS.find(setup => setup.terrain === terrain && setup.stage === 'early' && setup.population === 37);
            write([variant, ...stocks.map(stock => {
                const { settlements: [settlement] } = new Game(scenario);
                const workersIn = name => settlement.resourceBuildings
                    .filter(building => building.name === name)
                    .reduce((total, building) => total + building.filledJobs.currentValue, 0);
                settlement.resourceBuildings.forEach(building => building.setNewFilledJobs(0));
                findStorage(settlement, Resources.coal).amount.setNewBaseValue(stock * 37, 'experiment');
                settlement.adjustJobs();
                const [kiln, other] = [workersIn('charcoal kiln'), workersIn(rival)];
                return `${kiln} / ${other} / ${settlement.jobsTaken.variable.currentValue - kiln - other}`;
            })]);
        }
        out.push('');
    }
    fs.writeFileSync(path.join(DIR, 'coal_cases.txt'), out.join('\n'));
}

(DIR ? describe : describe.skip)('job priority experiment', () => {
    const { random } = Math;
    beforeAll(() => {
        jest.useFakeTimers();
        ['log', 'warn', 'error', 'info', 'debug'].forEach(level => jest.spyOn(console, level).mockImplementation(() => {}));
    });
    afterAll(() => {
        Math.random = random;
        Settlement.prototype.calculateBuildingJobPriority = originalPriority;
        jest.useRealTimers();
    });

    if (REPORT) {
        test('write the report', () => {
            writeReport();
            writeCoalCases();
        }, 60 * 60 * 1000);
    } else {
        beforeAll(installRandomStreams);

        test('the copy of the formula still matches the game', () => {
            const { settlements: [settlement] } = new Game(SCENARIOS.testScenario);
            const copy = makePriority(INPUT_FACTORS.current, false);
            settlement.resourceBuildings.forEach((building, i) =>
                expect(copy.call(settlement, building, i).priority).toBe(originalPriority.call(settlement, building, i).priority));
        });
        test('play all games', playAll, 24 * 60 * 60 * 1000);
    }
});
