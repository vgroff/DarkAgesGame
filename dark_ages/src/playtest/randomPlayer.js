/**
 * Plays games with random moves while all checks run, and shortens the list of moves that leads to a problem.
 * Everything follows from the seed, so a game can be played again exactly.
 */
import Game from '../game_logic/game';
import { Resources } from '../game_logic/settlement/resource';
import { SCENARIOS } from '../game_logic/scenarios';
import { Logger } from '../game_logic/logger';
import { GameChecker } from './gameChecker';
import { listMoves, prepareMove } from './moves';
import { createRandom, withSeededRandom } from './seededRandom';

const TERRAINS = ['Marshlands', 'Farmlands', 'Woodlands', 'Mountains'];
const WEIGHTS = {
    build: 6, demolish: 1.5, upgrade: 2, downgrade: 0.7, workers: 7, 'auto-assign': 0.3, ration: 3, trade: 3, research: 4,
    arm: 1.5, disarm: 0.7, culture: 0.1, religion: 0.1, privilege: 0.3, 'propose agreement': 0.3, 'cancel agreement': 0.2,
};
const REFUSED_PART = 0.05; // How often to try something that is not allowed
const MAX_MOVES_PER_DAY = 5;

/** What kind of game to play. Plain data, so that it can be part of a report. */
export function createSetup(seed) {
    const random = createRandom(seed * 7919);
    const isRich = random() < 0.4;
    return {
        scenario: random() < 0.5 ? 'newGame' : 'testScenario',
        changes: {
            playerTerrain: TERRAINS[seed % TERRAINS.length],
            ...(random() < 0.6 && { legitimacyBonus: 2 }), // Nobody rebels, so the game lasts longer
            ...(random() < 0.5 && { eventBanUntilDay: null }),
        },
        // Added to what the scenario gives
        extraResources: isRich ? { research: 400, wood: 300, stone: 300, iron: 100, coal: 100, 'labour time': 1500, food: 300 } : {},
        autoAssign: random() < 0.5,
        gameSeed: seed,
    };
}

export function createGame({ scenario, changes, extraResources }) {
    const base = SCENARIOS[scenario];
    const startingResources = { ...base.startingResources };
    Object.entries(extraResources).forEach(([name, amount]) => {
        // Goods that don't fit would be lost, so ask no more than that
        startingResources[name] = (startingResources[name] || 0) + amount;
    });
    Object.keys(startingResources).forEach(name => {
        if (!Object.values(Resources).some(resource => resource.name === name)) throw Error(`unknown resource ${name}`);
    });
    return new Game({ ...base, ...changes, startingResources });
}

function pickWeighted(random, types) {
    let left = random() * types.reduce((total, type) => total + WEIGHTS[type], 0);
    return types.find(type => { left -= WEIGHTS[type]; return left < 0; }) || types[types.length - 1];
}
const pick = (random, list) => list[Math.floor(random() * list.length)];

/** The things that stop the clock come first: traits, privileges, events and battles. */
function chooseUrgentMove(context, random) {
    const isStopped = context.game.gameClock.isForceStopped();
    for (const type of ['trait', 'battle', 'choose', 'confirm privileges']) {
        if (type === 'confirm privileges' && !isStopped) continue;
        const moves = listMoves(context, type).filter(move => {
            const prepared = prepareMove(context, move);
            return prepared && prepared.isAllowed;
        });
        if (moves.length > 0) return pick(random, moves);
    }
    return null;
}

function chooseMove(context, random) {
    for (let tries = 0; tries < 20; tries++) {
        const moves = listMoves(context, pickWeighted(random, Object.keys(WEIGHTS)));
        if (moves.length === 0) continue;
        const move = pick(random, moves);
        const prepared = prepareMove(context, move);
        if (!prepared) continue;
        if (prepared.isAllowed || (prepared.refuses && random() < REFUSED_PART)) return move;
    }
    return null;
}

/** Decides with a stream of random numbers of its own, so that the moves don't influence the luck in the game directly. */
export class RandomPlayer {
    constructor({ gameSeed, autoAssign }) {
        this.random = createRandom(gameSeed + 1000003);
        this.autoAssign = autoAssign;
        this.movesLeft = 0;
    }
    startDay() {
        this.movesLeft = Math.floor(this.random() * (MAX_MOVES_PER_DAY + 1));
    }
    /** The next move, or null to go to the next day. */
    getMove(context) {
        const urgentMove = chooseUrgentMove(context, this.random);
        if (urgentMove) return urgentMove;
        if (this.autoAssign) {
            this.autoAssign = false;
            return { type: 'auto-assign', on: true };
        }
        if (this.movesLeft <= 0) return null;
        this.movesLeft -= 1;
        return chooseMove(context, this.random);
    }
}

/** Does the moves of an earlier game again. Skips those that are not possible anymore. */
export class ReplayPlayer {
    /** @param {{day: number, move: object}[]} steps */
    constructor(steps) {
        this.steps = [...steps];
    }
    startDay() {}
    getMove(context) {
        while (this.steps.length > 0 && this.steps[0].day <= context.game.gameClock.currentValue) {
            const { move } = this.steps.shift();
            const prepared = prepareMove(context, move);
            if (prepared && (prepared.isAllowed || prepared.refuses)) return move;
        }
        return null;
    }
}

/**
 * @param {object} setup see createSetup()
 * @param {object} player a RandomPlayer or ReplayPlayer
 * @param {number} days stops earlier if the game is over or the clock is stuck
 * @param {function} [shouldStop] (problem) => whether the rest of the game isn't needed
 * @returns {{problems: object[], steps: {day, move}[], days: number, game}} each problem also has `step`, the number of
 * moves before it
 */
export function playGame({ setup, player, days, checkScreens = true, shouldStop = () => false }) {
    const { fileLog } = Logger.getLogger();
    const realLog = console.log;
    console.log = () => {};
    try {
        return withSeededRandom(setup.gameSeed, () => {
            fileLog.length = 0; // It is never emptied otherwise, and gets big over many games
            const game = createGame(setup);
            const checker = new GameChecker(game, { checkScreens });
            const context = { game, getChoices: event => checker.getChoices(event) };
            const steps = [];
            const problems = [];
            let isDone = false;
            const add = found => {
                problems.push(...found.map(problem => ({ ...problem, step: steps.length })));
                if (found.some(shouldStop)) isDone = true;
            };
            add(checker.checkNow());
            while (!isDone && game.gameClock.currentValue < days && !game.isGameOver) {
                player.startDay();
                for (let move = player.getMove(context); move && !isDone && !game.isGameOver; move = player.getMove(context)) {
                    const prepared = prepareMove(context, move);
                    steps.push({ day: game.gameClock.currentValue, move });
                    add(checker.act(prepared, prepared.run));
                }
                if (isDone || game.isGameOver) break;
                const day = game.gameClock.currentValue;
                add(checker.nextDay());
                if (game.gameClock.currentValue === day) break; // Stuck
            }
            checker.detach();
            game.gameClock.killTimer();
            return { problems, steps, days: game.gameClock.currentValue, game };
        });
    } finally {
        console.log = realLog;
    }
}

const isSame = (a, b) => a.check === b.check && a.about === b.about;

/**
 * Leaves out as many moves as possible, in ever smaller groups, for as long as the problem still happens.
 * @param {number} maxGames how many times to play the game again at most
 */
export function shortenSteps({ setup, steps, problem, maxGames = 80 }) {
    const days = problem.day + 1;
    let gamesLeft = maxGames;
    const findProblem = candidate => {
        gamesLeft -= 1;
        const { problems } = playGame({
            setup, player: new ReplayPlayer(candidate), days, checkScreens: problem.about.includes('screen'), shouldStop: other => isSame(other, problem),
        });
        return problems.find(other => isSame(other, problem));
    };
    let best = steps.slice(0, problem.step);
    let bestProblem = findProblem(best);
    if (!bestProblem) return { steps: best, problem, isConfirmed: false };
    for (let size = Math.ceil(best.length / 2); size >= 1 && gamesLeft > 0; size = size === 1 ? 0 : Math.ceil(size / 2)) {
        for (let start = best.length - size; start > -size && gamesLeft > 0; start -= size) {
            const candidate = best.filter((_, i) => i < start || i >= start + size);
            if (candidate.length === best.length) continue;
            const found = findProblem(candidate);
            if (found) [best, bestProblem] = [candidate.slice(0, Math.max(found.step, 0)), found];
        }
    }
    return { steps: best, problem: bestProblem, isConfirmed: true };
}
