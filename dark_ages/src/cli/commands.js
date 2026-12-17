/**
 * The commands of the command line: what they are called, how to type them, and what they do. Everything that the
 * player can do becomes a move of playtest/moves.js, and so goes through game_logic/playerActions.js like a button.
 */
import { Cultures, LEADER_PRESETS, getAllowedReligions } from '../game_logic/character';
import { canMake, getBattleMoves, getEventChoices } from '../game_logic/playerActions';
import { MilitaryUnits } from '../game_logic/settlement/military';
import { Resources } from '../game_logic/settlement/resource';
import { titleCase } from '../game_logic/utils';
import { formatProblem } from '../playtest/problem';
import { prepareMove } from '../playtest/moves';
import { elementToText, inspectVariable } from '../playtest/tooltip';
import { findVariable, listVisibleVariables, searchPaths } from '../playtest/variablePaths';
import { findOption, readNumber, simplify, splitNumber } from './names';
import {
    getActiveEvents, getPlayerSettlement, showArmy, showBuildings, showCharacter, showEvent, showMarket, showMessageLog,
    showNeighbours, showResearch, showSettlementHeader, showStatus, showTopBar, showTutorial, showUnread,
} from './screens';
import { CliError } from './session';

// ─── Finding things by name ───────────────────────────────────────────────────

const settlementOf = game => getPlayerSettlement(game);
const buildingOptions = game => settlementOf(game).getBuildings().map(building => ({ names: [titleCase(building.id !== building.name ? building.id : building.displayName), building.displayName, building.name], value: building.id }));
const findBuilding = (game, typed) => findOption(typed, buildingOptions(game), 'building');
const resourceOptions = list => list.map(resource => ({ names: [resource.name], value: resource.name }));
const findAnyResource = (typed) => findOption(typed, resourceOptions(Object.values(Resources)), 'good');
const findUnit = typed => findOption(typed, MilitaryUnits.allUnitNames.map(name => ({ names: [name], value: name })), 'kind of soldier');
const researchItems = game => Object.values(game.playerCharacter.faction.researchTree).flat();
const findEvent = (game, typed) => findOption(typed, getActiveEvents(game).map(event => ({ names: [event.name], value: event })), 'event going on');

function findTrait(game, typed) {
    const options = Object.entries(game.playerCharacter.traitGroups).flatMap(([group, { choices }]) =>
        choices.map((Trait, index) => ({ names: [new Trait().name], value: { group, index } })));
    return findOption(typed, options, 'trait');
}

/** The single event that is waiting for something, or the one that was named */
function pickEvent(game, words, isWaiting) {
    if (words.length > 0) return findEvent(game, words.join(' '));
    const waiting = getActiveEvents(game).filter(isWaiting);
    if (waiting.length === 1) return waiting[0];
    if (waiting.length === 0) throw new CliError('No event is waiting for that');
    throw new CliError(`Which event? ${waiting.map(({ name }) => name).join(', ')}`);
}

// ─── Commands that do something in the game ───────────────────────────────────
// Each returns the moves of playtest/moves.js that it stands for.

const BUILDING_ACTIONS = { build: 'Make a building one size larger', demolish: 'Make it one size smaller', upgrade: 'Upgrade a building to its next kind, e.g. mud huts to wooden huts', downgrade: 'Undo the last upgrade' };

export const ACTIONS = {
    ...Object.fromEntries(Object.entries(BUILDING_ACTIONS).map(([type, help]) => [type, {
        usage: `${type} <building>`, help,
        toMoves: (game, words) => [{ type, building: findBuilding(game, words.join(' ')) }],
    }])),
    assign: {
        usage: 'assign <building> <+N | -N | N>',
        help: 'Put N more people to work in a building (+N), take N away (-N), or make it exactly N. Like the + and - buttons of a building.',
        toMoves: (game, words) => {
            const { name, number } = splitNumber(words);
            const building = findBuilding(game, name);
            const { value, isChange } = readNumber(number, 'The number of workers');
            const filled = settlementOf(game).getBuildingById(building).filledJobs;
            const change = isChange ? value : value - (filled ? filled.currentValue : 0);
            if (change === 0) throw new CliError('That is already the number of workers');
            return [{ type: change > 0 ? 'addWorkers' : 'removeWorkers', building, amount: Math.abs(change) }];
        },
    },
    'auto-assign': {
        usage: 'auto-assign on|off',
        help: 'The "Auto-assign unemployed" box: give people without a job a job, now and from now on',
        toMoves: (game, [onOff]) => {
            if (!['on', 'off'].includes(onOff)) throw new CliError('Type: auto-assign on, or auto-assign off');
            return [{ type: 'setAutoAssign', on: onOff === 'on' }];
        },
    },
    ration: {
        usage: 'ration <good> <amount | +change | -change>',
        help: 'Set the ration that you want to give, as a part of the ideal ration (1 is a full ration), e.g. "ration food 0.6" or "ration coal -0.05"',
        toMoves: (game, words) => {
            const { name, number } = splitNumber(words);
            const settlement = settlementOf(game);
            const resource = findOption(name, resourceOptions(settlement.rationResources), 'ration');
            const { value, isChange } = readNumber(number, 'The ration');
            const ration = settlement.rationsDemanded[settlement.rationResources.findIndex(({ name }) => name === resource)];
            const change = isChange ? value : Number((value - ration.currentValue).toFixed(6));
            if (change === 0) throw new CliError('That is already the ration');
            return [{ type: 'changeRation', resource, change }];
        },
    },
    ...Object.fromEntries(['buy', 'sell'].map(type => [type, {
        usage: `${type} <good> <amount>`,
        help: `${titleCase(type)} more on the market each day, per inhabitant (one click of the ${titleCase(type)} button is 0.01). `
            + (type === 'buy' ? 'Buying more first sells less, if you sell this.' : 'Selling more first buys less, if you buy this.'),
        toMoves: (game, words) => {
            const { name, number } = splitNumber(words);
            const resource = findOption(name, resourceOptions(settlementOf(game).market.marketResources.map(({ resource }) => resource)), 'good on the market');
            return [{ type, resource, amount: readNumber(number, 'The amount').value }];
        },
    }])),
    trade: {
        usage: 'trade <amount> <your good> for <amount> <their good>',
        help: 'Propose a trade agreement to the neighbouring settlement: each year you deliver the first and get the second. See "neighbours".',
        toMoves: (game, words) => {
            const text = words.join(' ');
            const match = text.match(/^\s*(\d+)\s+(.+?)\s+for\s+(\d+)\s+(.+?)\s*$/i);
            if (!match) throw new CliError('Type it like: trade 20 wood for 10 iron');
            const [, offerAmount, offer, requestAmount, request] = match;
            return [{ type: 'proposeTrade', offer: findAnyResource(offer), request: findAnyResource(request), offerAmount: Number(offerAmount), requestAmount: Number(requestAmount) }];
        },
    },
    'cancel-trade': {
        usage: 'cancel-trade <number>',
        help: 'End one of your trade agreements, by its number in "neighbours"',
        toMoves: (game, [number]) => [{ type: 'cancelTrade', index: readNumber(number, 'The number of the agreement').value - 1 }],
    },
    ...Object.fromEntries([['arm', 'Make people soldiers, with weapons from the stock'], ['disarm', 'Make soldiers civilians again, and put their weapons back']].map(([type, help]) => [type, {
        usage: `${type} <kind of soldier> [N]`, help,
        toMoves: (game, words) => {
            const { name, number } = splitNumber(words, '1');
            return [{ type, unit: findUnit(name), amount: readNumber(number, 'The number of soldiers').value }];
        },
    }])),
    research: {
        usage: 'research <name>',
        help: 'Research something, paid with the research in your stock. See "research" for what is next in each line.',
        toMoves: (game, words) => {
            if (words.length === 0) return null; // Shows the research screen
            return [{ type: 'research', name: findOption(words.join(' '), researchItems(game).map(({ name }) => ({ names: [name], value: name })), 'research') }];
        },
    },
    trait: {
        usage: 'trait <name>',
        help: 'Choose a personal trait of your character. It replaces the one of the same kind. See "character".',
        toMoves: (game, words) => [{ type: 'chooseTrait', ...findTrait(game, words.join(' ')) }],
    },
    preset: {
        usage: 'preset <name>',
        help: `Choose all five traits at once: ${LEADER_PRESETS.map(({ name }) => name).join(', ')}`,
        toMoves: (game, words) => [{ type: 'choosePreset', preset: findOption(words.join(' '), LEADER_PRESETS.map(({ name }) => ({ names: [name], value: name })), 'preset') }],
    },
    culture: {
        usage: 'culture <name>',
        help: `Change the culture of your character: ${Object.keys(Cultures).join(', ')}`,
        toMoves: (game, words) => [{ type: 'chooseCulture', culture: findOption(words.join(' '), Object.keys(Cultures).map(key => ({ names: [new Cultures[key]().name, key], value: key })), 'culture') }],
    },
    religion: {
        usage: 'religion <name>',
        help: 'Change the religion of your character, to one that goes with the culture',
        toMoves: (game, words) => [{
            type: 'chooseReligion',
            index: findOption(words.join(' '), getAllowedReligions(game.playerCharacter.culture).map((Religion, index) => ({ names: [new Religion().name], value: index })), 'religion that goes with your culture'),
        }],
    },
    privilege: {
        usage: 'privilege <noble|citizen|clergy> <+1|-1>, or: privilege confirm',
        help: 'Give a group one more privilege or one less. The clock stops until you confirm the changes.',
        toMoves: (game, words) => {
            if (words.length === 1 && simplify(words[0]) === 'confirm') return [{ type: 'confirmPrivileges' }];
            const { name, number } = splitNumber(words);
            const { privileges } = game.playerCharacter.faction;
            const index = findOption(name, privileges.map(({ name }, index) => ({ names: [name], value: index })), 'privilege');
            return [{ type: 'changePrivilege', index, change: readNumber(number, 'The change').value }];
        },
    },
    rename: {
        usage: 'rename settlement|character|faction <new name>',
        help: 'Give your settlement, character or faction another name',
        toMoves: (game, [what, ...name]) => {
            const type = { settlement: 'renameSettlement', character: 'renameCharacter', faction: 'renameFaction' }[what];
            if (!type) throw new CliError('Type: rename settlement <name>, rename character <name> or rename faction <name>');
            return [{ type, name: name.join(' ') }];
        },
    },
    choose: {
        usage: 'choose [<event>] <number>',
        help: 'Answer an event: the number of a choice in its text. Name the event if more than one is waiting.',
        toMoves: (game, words) => {
            const { name, number } = splitNumber(words);
            const event = pickEvent(game, name ? [name] : [], other => getEventChoices(other).length > 0);
            const index = readNumber(number, 'The number of the choice').value - 1;
            return [...(event.read ? [] : [{ type: 'readEvent', event: event.name }]), { type: 'chooseForEvent', event: event.name, index }];
        },
    },
    battle: {
        usage: 'battle <move>, or: battle close',
        help: 'Your move in a battle, e.g. "battle skirmish", "battle move in", "battle manoeuvre", "battle clash" or "battle flee". "battle close" closes the report at the end.',
        toMoves: (game, words) => {
            const event = pickEvent(game, [], other => other.occurrence.battle);
            if (words.length === 1 && simplify(words[0]) === 'close') return [{ type: 'closeBattleReport', event: event.name }];
            const moves = getBattleMoves(event);
            if (moves.length === 0) throw new CliError('The battle is over. Close the report with: battle close');
            return [{ type: 'battleMove', event: event.name, move: findOption(words.join(' '), moves.map(move => ({ names: [move.replace('_', ' ')], value: move })), 'move') }];
        },
    },
    read: {
        usage: 'read',
        help: 'Close the messages and events that you have read. The game only goes on after that, like the pop-ups of the game.',
        toMoves: game => {
            const moves = [
                ...game.gameMessages.map(() => ({ type: 'readMessage' })),
                ...getActiveEvents(game).filter(event => !event.read).map(event => ({ type: 'readEvent', event: event.name })),
            ];
            if (moves.length === 0) throw new CliError('There is nothing to read');
            return moves;
        },
    },
};

// ─── Commands that only show something ────────────────────────────────────────

export const SCREENS = {
    status: { help: 'Everything on the main screen: the top bar, your settlement, buildings, rations, stock, market, army, events', show: ({ game }) => showStatus(game) },
    buildings: { help: 'Every building with its tooltip, and what building and upgrading cost', show: ({ game }) => showBuildings(game, settlementOf(game), { details: true }) },
    market: { help: 'The trading tab: prices, and what you buy and sell', show: ({ game }) => `${showTopBar(game)}\n${showMarket(game, settlementOf(game))}` },
    army: { help: 'The military tab: soldiers, weapons, army strength', show: ({ game }) => showArmy(game, settlementOf(game)) },
    character: { help: 'Your character: culture, religion, traits, skills, privileges', show: ({ game }) => showCharacter(game) },
    research: { help: 'The research of your faction (to research something: research <name>)', show: ({ game }) => showResearch(game) },
    neighbours: { help: 'The other settlement, and your trade agreements with it', show: ({ game }) => showNeighbours(game) },
    events: { help: 'The events that are going on, with their choices', show: ({ game }) => getActiveEvents(game).map(event => showEvent(game, event)).join('\n\n') || 'No events are going on.' },
    messages: {
        usage: 'messages [N]',
        help: 'The unread messages, and the last N messages of the game (default 10)',
        show: ({ game }, words) => [
            game.gameMessages.length > 0 ? `Unread:\n${game.gameMessages.map(message => `  ${message}`).join('\n')}\n` : 'No unread messages.\n',
            `The last messages:\n${showMessageLog(game, words[0] ? Number(words[0]) : 10)}`,
        ].join('\n'),
    },
    inspect: {
        usage: 'inspect <name> [--depth N], or: inspect --list',
        help: 'Show a number with its tooltip, as when you hover over it. --depth 2 also opens the tooltips of the numbers in it, and so on. '
            + 'A name can be what the screen shows ("happiness", "food ration"), or a path such as "buildings/farm/productivity". '
            + 'A path can go on into the tooltip: "happiness/happiness from food".',
        show: ({ game }, words, options) => inspect(game, words.join(' '), options),
    },
    options: {
        usage: 'options [word]',
        help: 'What you can do now, and why the rest isn\'t possible. With a word, only the lines that contain it.',
        show: (session, words) => listOptions(session, words.join(' ')),
    },
    checks: { help: 'Everything that the automatic checks found in this game (not part of the game)', show: ({ file }) => file.problems.map(formatProblem).join('\n') || 'The checks found nothing.' },
    history: { help: 'Everything you did in this game, by day', show: session => showHistory(session) },
    tutorial: { help: 'How to play: the tutorial of the game', show: () => TUTORIAL_INTRO + showTutorial() },
};

function inspect(game, text, { depth = 1, list = false }) {
    if (list || !text) {
        return `What is on screen, and in the tooltips (anything else can be found as well, try a word):\n${listVisibleVariables(game).map(({ path }) => `  ${path}`).join('\n')}`;
    }
    let found = findVariable(game, text);
    if (!found) {
        // Your own settlement first: the others start with their name
        const others = game.settlements.slice(1).map(({ name }) => `${name.toLowerCase()}/`);
        const allPaths = searchPaths(game, text);
        const ownPaths = allPaths.filter(path => !others.some(prefix => path.startsWith(prefix)));
        const preferred = ownPaths.length > 0 ? ownPaths : allPaths;
        // "food/amount": the paths that end with what was typed
        const typedEnd = text.split('/').map(simplify).join('/');
        const ending = preferred.filter(path => path.split('/').map(simplify).join('/').endsWith(typedEnd));
        const paths = ending.length > 0 ? ending : preferred;
        if (paths.length === 0) return inspectEvent(game, text);
        if (paths.length > 1 && !paths.some(path => simplify(path.split('/').pop()) === simplify(text))) {
            return `"${text}" could be:\n${paths.slice(0, 30).map(path => `  ${path}`).join('\n')}${paths.length > 30 ? `\n  ... and ${paths.length - 30} more` : ''}`;
        }
        found = findVariable(game, paths.find(path => simplify(path.split('/').pop()) === simplify(text)) || paths[0]);
    }
    return `${found.path}\n${inspectVariable(found.variable, { depth: Number(depth) })}`;
}

/** Events aren't Variables, but some have a tooltip on screen, like "Harvest this year" in the top bar */
function inspectEvent(game, text) {
    const events = [game.harvestEvent, ...getPlayerSettlement(game).settlementEvents];
    const event = events.find(({ name }) => simplify(name).includes(simplify(text)));
    if (!event) throw new CliError(`Nothing is called "${text}". Try one word, or: inspect --list`);
    return event.getText().map(line => elementToText(line).trim()).join('\n');
}

/** The moves as they are saved in the game file, by day as the game shows it */
function showHistory({ game, file }) {
    const dayText = day => game.gameClock.timeTranslator(day).text;
    const lines = file.steps.map(({ day, move, refused }) => {
        const { type, ...params } = move;
        return `${dayText(day)}: ${type} ${Object.values(params).join(' ')}${refused ? ` (refused: ${refused})` : ''}`;
    });
    return [...lines, `Now: ${dayText(file.day)}`].join('\n');
}

// ─── What can be done now ─────────────────────────────────────────────────────

/**
 * The commands that are worth listing, with the move they stand for: what the screens show, but not the buttons that can
 * never work, such as upgrading a building that has no upgrade.
 */
function listCandidates(game) {
    const settlement = settlementOf(game);
    const buildings = settlement.getBuildings().filter(building => building.unlocked);
    // The id, where it differs from the name: the Mountains have a second coal mine, the "mountain coal mine"
    const name = building => building.id !== building.name ? building.id
        : simplify(building.displayName) === simplify(building.name) ? building.name : building.displayName.toLowerCase();
    const candidates = [];
    const add = (command, move) => candidates.push({ command, move });
    const readMoves = ACTIONS.read.toMoves;
    try { add('read', readMoves(game)[0]); } catch (error) { /* Nothing to read */ }
    getActiveEvents(game).forEach(event => {
        getEventChoices(event).forEach((choice, index) => add(`choose ${index + 1}  (${event.name}: ${choice.name})`, { type: 'chooseForEvent', event: event.name, index }));
        getBattleMoves(event).forEach(move => add(`battle ${move.replace('_', ' ')}`, { type: 'battleMove', event: event.name, move }));
        if (event.occurrence.battle && event.occurrence.battle.ended) add('battle close', { type: 'closeBattleReport', event: event.name });
    });
    const traitsMissing = Object.values(game.playerCharacter.traitGroups).filter(({ trait }) => !trait).length;
    if (traitsMissing > 0) LEADER_PRESETS.forEach(({ name }) => add(`preset ${name}`, { type: 'choosePreset', preset: name }));
    for (const building of buildings) {
        const types = ['build', 'demolish', ...(building.upgrades[building.currentUpgradeIndex] ? ['upgrade'] : []), ...(building.currentUpgradeIndex > 0 ? ['downgrade'] : [])];
        types.forEach(type => add(`${type} ${name(building)}`, { type, building: building.id }));
        if (building.totalJobs && building.totalJobs.currentValue > 0) {
            add(`assign ${name(building)} +1`, { type: 'addWorkers', building: building.id, amount: 1 });
            add(`assign ${name(building)} -1`, { type: 'removeWorkers', building: building.id, amount: 1 });
        }
    }
    settlement.rationResources.filter(resource => canMake(settlement, resource)).forEach(({ name }) => {
        add(`ration ${name} +0.01`, { type: 'changeRation', resource: name, change: 0.01 });
        add(`ration ${name} -0.01`, { type: 'changeRation', resource: name, change: -0.01 });
    });
    settlement.market.marketResources.filter(({ resource }) => canMake(settlement, resource)).forEach(({ resource: { name } }) => ['buy', 'sell'].forEach(type => add(`${type} ${name} 0.01`, { type, resource: name, amount: 0.01 })));
    MilitaryUnits.allUnitNames.forEach(unit => {
        add(`arm ${unit} 1`, { type: 'arm', unit, amount: 1 });
        if (settlement.resourceStorages.some(({ resource, amount }) => resource.name === unit && amount.currentValue > 0)) add(`disarm ${unit} 1`, { type: 'disarm', unit, amount: 1 });
    });
    Object.values(game.playerCharacter.faction.researchTree).forEach(list => {
        const next = list.find(({ researched }) => !researched);
        if (next) add(`research ${next.name}`, { type: 'research', name: next.name });
    });
    game.playerCharacter.faction.privileges.forEach(({ name }, index) => [1, -1].forEach(change => (
        add(`privilege ${name.split(' ')[0]} ${change > 0 ? '+1' : '-1'}`, { type: 'changePrivilege', index, change })
    )));
    add('privilege confirm', { type: 'confirmPrivileges' });
    game.tradeAgreements.forEach((agreement, index) => add(`cancel-trade ${index + 1}`, { type: 'cancelTrade', index }));
    return candidates;
}

function listOptions(session, filter) {
    const { game } = session;
    const lines = { yes: [], no: [] };
    for (const { command, move } of listCandidates(game)) {
        if (filter && !simplify(command).includes(simplify(filter))) continue;
        const prepared = prepareMove(game, move);
        if (!prepared) continue;
        if (prepared.isAllowed) lines.yes.push(`  ${command}`);
        else lines.no.push(`  ${command}: ${prepared.reason}`);
    }
    const reason = session.whyNotAdvance();
    return [
        reason ? `advance: ${reason}` : 'advance: yes',
        `You can:\n${lines.yes.join('\n') || '  nothing'}`,
        `You can't:\n${lines.no.join('\n') || '  -'}`,
        'Trade agreements: see "neighbours" and "help trade". Names: "help rename".',
    ].join('\n');
}

// ─── Help ─────────────────────────────────────────────────────────────────────

export const TUTORIAL_INTRO = `This is the tutorial of the game. On the command line:
- Hovering over a number to see its tooltip is: inspect <name>. Opening the tooltips inside it is: inspect <name> --depth 2
- Buttons are commands; "options" lists what you can do now, and why the rest isn't possible.
- Time only passes with "advance". It stops for messages and events, which you close with "read".
- "help" lists all commands.

`;

export function showHelp(topic) {
    const all = { ...SCREENS, ...ACTIONS, ...GAME_COMMANDS };
    if (topic) {
        const command = all[topic];
        if (!command) throw new CliError(`There is no command "${topic}". Type: help`);
        return `${command.usage || topic}\n  ${command.help}`;
    }
    // The help under the usage, because some usages are long
    const list = commands => Object.entries(commands).map(([name, { usage, help }]) => `  ${usage || name}\n      ${help}`).join('\n');
    return [
        'Dark Ages on the command line. Every command is: node <path to dark_ages>/src/cli/play.js <command> [--game <file>]',
        'The game is kept in game.json in the folder you are in, unless you give --game <file>.',
        '',
        'The game:',
        list(GAME_COMMANDS),
        '',
        'Looking (changes nothing):',
        list(SCREENS),
        '',
        'Doing (like the buttons of the game):',
        list(ACTIONS),
        '',
        'Names can be shortened, as long as only one thing fits: "build lumber" is "build lumberjack\'s hut". Capitals and punctuation don\'t matter.',
        'Below the game you may see "AUTOMATIC CHECKS". Those are not part of the game, but bugs found by checks that run while you play. Please report them.',
    ].join('\n');
}

export const GAME_COMMANDS = {
    new: {
        usage: 'new --seed N [--scenario new|test|bandits] [--terrain T] [--difficulty intended|easy] [--no-checks]',
        help: 'Start a new game. The seed decides everything that is left to chance, also the terrain if you don\'t choose one (Marshlands, Farmlands, Woodlands, Mountains).',
    },
    advance: {
        usage: 'advance [N] | advance --until-event',
        help: 'Let N days pass (default 1). Stops early when a message or event comes up. --until-event goes on until something happens (at most 120 days).',
    },
    help: { usage: 'help [command]', help: 'All commands, or more about one' },
};

/** Days that "advance --until-event" goes on at most */
export const MAX_DAYS_UNTIL_EVENT = 120;

export { showEvent, showUnread, showTopBar, showSettlementHeader };
