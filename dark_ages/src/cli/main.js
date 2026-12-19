/**
 * Runs one command of the command line, see README.md. Reads the game file, plays the game again up to where it was,
 * does the command, saves the game file and returns what to print.
 */
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { formatProblem } from '../playtest/problem';
import {
    ACTIONS, GAME_COMMANDS, MAX_DAYS_UNTIL_EVENT, SCREENS, TUTORIAL_INTRO, showEvent, showHelp, showSettlementHeader, showTopBar, showUnread,
} from './commands';
import { readNumber } from './names';
import { getActiveEvents, getPlayerSettlement, showStatus, showTutorial } from './screens';
import { CliError, Session, createGameFile } from './session';
import { coalNeedFactors } from '../game_logic/seasons';
import { roundNumber, titleCase } from '../game_logic/utils';

const OPTIONS_WITH_VALUE = ['game', 'seed', 'scenario', 'terrain', 'difficulty', 'depth'];

/** Splits the words of the command line into the command, its words, and the --options */
export function parseArguments(argv) {
    const words = [];
    const options = {};
    for (let i = 0; i < argv.length; i++) {
        const option = argv[i].match(/^--([\w-]+)$/);
        if (!option) words.push(argv[i]);
        else if (OPTIONS_WITH_VALUE.includes(option[1])) options[option[1]] = argv[++i];
        else options[option[1]] = true;
    }
    return { command: (words.shift() || 'help').toLowerCase(), words, options };
}

/** The steps one per line, so that the file is easy to read and to compare */
function toJson(file) {
    const { steps, problems, ...rest } = file;
    const list = items => (items.length === 0 ? '[]' : `[\n${items.map(item => `    ${JSON.stringify(item)}`).join(',\n')}\n  ]`);
    return JSON.stringify({ ...rest, steps: 'STEPS', problems: 'PROBLEMS' }, null, 2)
        .replace('"STEPS"', list(steps)).replace('"PROBLEMS"', list(problems)) + '\n';
}

function readGameFile(fileName) {
    if (!fs.existsSync(fileName)) throw new CliError(`There is no game in ${fileName}. Start one with: new --seed <number>`);
    return JSON.parse(fs.readFileSync(fileName, 'utf8'));
}

function getGameVersion() {
    try {
        return execSync('git rev-parse --short HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch (error) {
        return 'unknown';
    }
}

/** What the automatic checks found during this command, apart from the game */
function showProblems(problems) {
    if (problems.length === 0) return '';
    const unknown = problems.filter(({ known }) => !known);
    const known = problems.length - unknown.length;
    if (unknown.length === 0) return `\n(The automatic checks found ${known} problem${known === 1 ? '' : 's'} that the developer knows about already. See: checks)`;
    return [
        '',
        '=== AUTOMATIC CHECKS: not part of the game. Bugs found while you played; please report them. ===',
        ...unknown.map(formatProblem),
        ...(known > 0 ? [`(and ${known} that the developer knows about already. All of them: checks)`] : []),
    ].join('\n');
}

/** The output after an action or a day: the pop-ups that are open now */
function showAfterwards(session, alreadyShown) {
    const unread = showUnread(session.game, alreadyShown);
    return unread ? `\n${unread}` : '';
}

/** Why advance stopped: the events and messages that came up, by name */
function describeWhatHappened(session) {
    const { length } = session.game.gameMessages;
    const things = [
        ...session.getUnreadEvents().map(({ name }) => `the event "${name}"`),
        ...(length > 0 ? [length === 1 ? 'a message' : `${length} messages`] : []),
    ];
    return `${things.join(' and ')} came up`;
}

function advance(session, words, options) {
    const { game } = session;
    const maxDays = options['until-event'] ? MAX_DAYS_UNTIL_EVENT : (words[0] ? readNumber(words[0], 'The number of days').value : 1);
    const startDay = game.gameClock.currentValue;
    let stop = null;
    let newSeason = null;
    for (let day = 0; day < maxDays && !stop; day++) {
        const reason = session.whyNotAdvance();
        if (reason) {
            if (day === 0) throw new CliError(`Can't advance: ${reason}`);
            stop = reason;
            break;
        }
        const seasonBefore = game.gameClock.translatedTime.season;
        session.nextDay('advance');
        const { season } = game.gameClock.translatedTime;
        // A new season stops advance too, as its coal need changes (open question 38)
        newSeason = season !== seasonBefore ? `${titleCase(season)} began (coal ×${roundNumber(coalNeedFactors[season].currentValue, 2)})` : null;
        if (game.isGameOver) stop = 'The game is over';
        else if (game.gameMessages.length > 0 || session.getUnreadEvents().length > 0) stop = describeWhatHappened(session);
        if (newSeason && !stop && day + 1 < maxDays) stop = newSeason.charAt(0).toLowerCase() + newSeason.slice(1);
        else if (newSeason && stop) stop = `${stop}, and ${newSeason.charAt(0).toLowerCase() + newSeason.slice(1)}`;
    }
    const passed = game.gameClock.currentValue - startDay;
    const lastDayNews = newSeason && !stop ? ` ${newSeason}.` : '';
    return [
        `${passed} day${passed === 1 ? '' : 's'} passed.${stop ? ` Stopped: ${stop}.` : ''}${lastDayNews}`,
        showTopBar(game),
        showSettlementHeader(getPlayerSettlement(game)),
    ].join('\n') + showAfterwards(session);
}

/** Does the moves of a command, and stops at the first that isn't allowed */
function doAction(session, command, words, typed) {
    const action = ACTIONS[command];
    const moves = action.toMoves(session.game, words);
    if (moves === null) return SCREENS[command].show(session, words, {});
    // Some actions say what really happened, which they read before and after the moves
    const report = action.report ? action.report(session.game, moves) : () => 'Done.';
    const lines = [];
    const loggedBefore = new Set(session.game.messageLog); // Not its length: an unread warning can be taken out of the log (question 90)
    for (const [i, move] of moves.entries()) {
        const { allowed, reason } = session.act(move, typed, [command, ...words].join(' '), i > 0);
        if (!allowed) {
            lines.push(`Not allowed: ${reason}`);
            break;
        }
    }
    if (lines.length === 0) {
        // What the game only writes in its message log (no pop-up), e.g. weapons that didn't fit when disarming
        const logged = session.game.messageLog.filter(entry => !loggedBefore.has(entry)).map(({ text }) => text).filter(text => !session.game.gameMessages.includes(text));
        lines.push(report(), ...logged.map(text => `Message log: ${text}`), showTopBar(session.game), showSettlementHeader(getPlayerSettlement(session.game))); // What most actions change
    }
    // What came of a choice or a move in a battle, as the pop-up shows it then. Also an event that was read: one without choices is closed by it.
    // Not after closing a battle report: that closes the pop-up. Showing the event again looked like a new raid (play test round 4)
    const eventNames = new Set(moves.filter(({ type }) => ['chooseForEvent', 'battleMove', 'readEvent'].includes(type)).map(({ event }) => event));
    const events = getActiveEvents(session.game).filter(event => eventNames.has(event.name));
    const shown = events.map(event => `\n${showEvent(session.game, event)}`).join('');
    return lines.join('\n') + shown + showAfterwards(session, events);
}

/**
 * @param {string[]} argv the words after "play.js"
 * @param {object} [settings]
 * @param {string} [settings.cwd] where game.json is
 * @returns {{ output: string, exitCode: number, timing: object }}
 */
export function main(argv, { cwd = process.cwd() } = {}) {
    const { command, words, options } = parseArguments(argv);
    const fileName = path.resolve(cwd, options.game || 'game.json');
    const typed = argv.join(' ');
    const timing = { moves: 0, days: 0, replay: 0 };
    const start = performance.now();
    let session = null;
    try {
        if (command === 'help') return { output: showHelp(words[0]), exitCode: 0, timing };
        if (command === 'tutorial') return { output: TUTORIAL_INTRO + showTutorial(), exitCode: 0, timing };
        const isKnown = [ACTIONS, SCREENS, GAME_COMMANDS].some(commands => commands[command]);
        if (!isKnown) throw new CliError(`There is no command "${command}". Type: help`);

        let file;
        if (command === 'new') {
            if (fs.existsSync(fileName) && !options.replace) throw new CliError(`There is a game in ${fileName} already. Add --replace to start again, or use --game <other file>.`);
            if (options.seed === undefined) throw new CliError('Give a seed: new --seed <number>');
            const seed = readNumber(options.seed, 'The seed').value;
            file = createGameFile({ seed, scenario: options.scenario, terrain: options.terrain, difficulty: options.difficulty, checks: !options['no-checks'], version: getGameVersion() });
        } else {
            file = readGameFile(fileName);
        }
        const replayStart = performance.now();
        session = new Session(file);
        timing.replay = performance.now() - replayStart;
        timing.moves = file.steps.length;
        timing.days = file.day;

        let output;
        if (command === 'new') {
            session.checkStart();
            output = `A new game, seed ${file.setup.gameSeed}, saved in ${fileName}.\nNew here? Type "tutorial" and "help".\n\n${showStatus(session.game)}${showAfterwards(session)}`;
        } else if (command === 'advance') {
            output = advance(session, words, options);
        } else if (ACTIONS[command]) {
            output = doAction(session, command, words, typed);
        } else {
            output = SCREENS[command].show(session, words, options);
        }
        const isChanged = command === 'new' || command === 'advance' || ACTIONS[command];
        if (isChanged) fs.writeFileSync(fileName, toJson(file));

        return { output: output + showProblems(session.newProblems), exitCode: 0, timing };
    } catch (error) {
        if (error instanceof CliError) return { output: error.message, exitCode: 1, timing };
        return { output: `The command line broke. This is a bug:\n${error.stack}`, exitCode: 2, timing };
    } finally {
        if (session) session.close();
        timing.total = performance.now() - start;
    }
}
