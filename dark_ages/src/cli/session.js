/**
 * A game of the command line is a seed and a list of moves. For every command it is played again from the start, then
 * the command is done, and the moves are saved. So every game can be repeated exactly, for example to look into a bug.
 *
 * The game gets its own stream of random numbers. Everything else that might use Math.random (the checks, the screens)
 * gets another one, so that whether the checks run or a screen is shown never changes how the game goes.
 */
import { playerActions } from '../game_logic/playerActions';
import { DIFFICULTY_PRESETS, SCENARIOS, TERRAIN_OPTIONS } from '../game_logic/scenarios';
import { updateWarnings } from '../game_logic/warnings';
import { GameChecker } from '../playtest/gameChecker';
import { prepareMove } from '../playtest/moves';
import { createGame } from '../playtest/randomPlayer';
import { createRandom } from '../playtest/seededRandom';

export const FILE_VERSION = 1;
export const SCENARIO_NAMES = { new: 'newGame', test: 'testScenario', bandits: 'banditRaid' };
const TERRAINS = TERRAIN_OPTIONS.map(({ id }) => id);

/**
 * A new game file. The setup has the form of playtest/randomPlayer.js, so its tools work on these games too.
 * @param {string} [terrain] if not given, the seed chooses
 * @param {string} [difficulty] 'intended' or 'easy', as on the first screen. Only for a new game.
 */
export function createGameFile({ seed, scenario = 'new', terrain, difficulty = 'intended', checks = true, version = '' }) {
    const scenarioId = SCENARIO_NAMES[scenario];
    if (!scenarioId) throw new CliError(`There is no scenario "${scenario}". Choose one of: ${Object.keys(SCENARIO_NAMES).join(', ')}`);
    const preset = DIFFICULTY_PRESETS[difficulty];
    if (!preset) throw new CliError(`There is no difficulty "${difficulty}". Choose one of: ${Object.keys(DIFFICULTY_PRESETS).join(', ')}`);
    const playerTerrain = terrain ? TERRAINS.find(name => name.toLowerCase() === terrain.toLowerCase()) : TERRAINS[Math.floor(createRandom(seed)() * TERRAINS.length)];
    if (!playerTerrain) throw new CliError(`There is no terrain "${terrain}". Choose one of: ${TERRAINS.join(', ')}`);
    const { id, label, description, ...difficultySettings } = preset;
    return {
        version: FILE_VERSION,
        gameVersion: version, // The commit of the code, as another version of the game can play differently
        setup: {
            scenario: scenarioId,
            changes: { ...(scenarioId === 'newGame' ? difficultySettings : {}), playerTerrain },
            extraResources: {},
            gameSeed: seed,
        },
        checks,
        day: 0,
        steps: [], // { day, move } as in playtest/moves.js, `command` as typed, and `refused` with the reason if it wasn't allowed
        problems: [], // What the automatic checks found, each only once
    };
}

/** A mistake of the person at the keyboard, rather than a bug */
export class CliError extends Error {}

export class Session {
    /** Plays the game of the file again, up to where it was. */
    constructor(file) {
        this.file = file;
        this.gameRandom = createRandom(file.setup.gameSeed);
        this.otherRandom = createRandom(file.setup.gameSeed + 1);
        this.realRandom = Math.random;
        Math.random = this.otherRandom;
        this.newProblems = [];
        this.game = this.inGame(() => createGame(file.setup));
        this.afterStep();
        file.steps.forEach((step, i) => {
            this.tickUntil(step.day);
            const move = prepareMove(this.game, step.move);
            if (!move) throw new CliError(`Move ${i + 1} (${JSON.stringify(step.move)}) can't be done again. Has the game changed since this game was started?`);
            this.inGame(move.run);
            this.afterStep();
        });
        this.tickUntil(file.day);
        // It joins late: the checker of the command before saw the moves and days until now
        this.checker = file.checks ? new GameChecker(this.game, { joinsLate: true }) : null;
    }
    /** Ends the session. Call this always, also after an error. */
    close() {
        if (this.checker) this.checker.detach();
        this.game.gameClock.killTimer();
        Math.random = this.realRandom;
    }
    /** Runs fn with the random numbers of the game. */
    inGame(fn) {
        Math.random = this.gameRandom;
        try {
            return fn();
        } finally {
            Math.random = this.otherRandom;
        }
    }
    /** The first time that a warning comes up it is sent as a message. The UI does that whenever it draws the screen. */
    afterStep() {
        this.inGame(() => updateWarnings(this.game));
    }
    tickUntil(day) {
        while (this.game.gameClock.currentValue < day) {
            const before = this.game.gameClock.currentValue;
            this.inGame(() => this.game.gameClock.forceTick());
            this.afterStep();
            if (this.game.gameClock.currentValue === before) throw new CliError(`The game is stuck on day ${before} while it is played again. Has the game changed since this game was started?`);
        }
    }

    /** Only once at the start of a new game. */
    checkStart() {
        if (this.checker) this.addProblems(this.checker.checkNow(), 'new');
    }
    /**
     * Does a move, see playtest/moves.js, and saves it, also if it isn't allowed. Returns { allowed, reason }.
     * @param {string} command what was typed, to go with what the checks find
     * @param {string} [asTyped] the command without its options, as `history` shows it
     * @param {boolean} [continues] whether this is not the first move of the command (`choose` reads the event first), which `history` leaves out
     */
    act(move, command, asTyped, continues = false) {
        const prepared = prepareMove(this.game, move);
        if (!prepared) throw new CliError(`That isn't there (any more): ${Object.values(move).join(' ')}`);
        this.file.steps.push({
            day: this.game.gameClock.currentValue, move, ...(asTyped && { command: asTyped }), ...(continues && { continues }),
            ...(!prepared.isAllowed && { refused: prepared.reason }),
        });
        let answer;
        const run = () => { answer = this.inGame(prepared.run); };
        if (this.checker) this.addProblems(this.checker.act(prepared, run), command);
        else run();
        this.afterStep();
        return answer || { allowed: false, reason: 'Something went wrong, see the automatic checks' };
    }
    /** Why the game can't go to the next day now, or null */
    whyNotAdvance() {
        const { game } = this;
        if (game.gameMessages.length > 0) return 'There are unread messages. Read them first with: read';
        if (this.getUnreadEvents().length > 0) return `Something happened (${this.getUnreadEvents().map(({ name }) => name).join(', ')}). Read it first with: read`;
        return playerActions.nextDay.can(game).reason;
    }
    nextDay(command) {
        const tick = () => this.inGame(() => this.game.gameClock.forceTick());
        if (this.checker) this.addProblems(this.checker.nextDay(tick), command);
        else tick();
        this.file.day = this.game.gameClock.currentValue;
        this.afterStep();
    }
    getUnreadEvents() {
        return this.game.settlements[0].settlementEvents.filter(event => event.isActive() && !event.read);
    }

    /** Keeps each problem once, with the number of the move after which it was found. */
    addProblems(problems, command) {
        const isSame = (a, b) => a.check === b.check && a.about === b.about;
        for (const problem of problems) {
            if (this.file.problems.some(other => isSame(other, problem))) continue;
            const found = { ...problem, afterMoves: this.file.steps.length, command };
            this.file.problems.push(found);
            this.newProblems.push(found);
        }
    }
}
