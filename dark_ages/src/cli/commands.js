/**
 * The commands of the command line: what they are called, how to type them, and what they do. Everything that the
 * player can do becomes a move of playtest/moves.js, and so goes through game_logic/playerActions.js like a button.
 */
import { Cultures, LEADER_PRESETS, getAllowedReligions } from '../game_logic/character';
import { ALL_BATTLE_MOVES, canMake, describeDisarm, getBattleMoves, getEventChoices, getMarketGoods, getTradeWarning } from '../game_logic/playerActions';
import { MilitaryUnits } from '../game_logic/settlement/military';
import { Resources } from '../game_logic/settlement/resource';
import { describeBattleMoves } from '../game_logic/events/battle';
import { fillInVariables } from '../game_logic/events/event';
import { roundNumber, titleCase } from '../game_logic/utils';
import { formatProblem } from '../playtest/problem';
import { prepareMove } from '../playtest/moves';
import { elementToText, inspectVariable, readTooltip } from '../playtest/tooltip';
import { findVariable, followTooltips, listShownVariables, listVisibleVariables, searchPaths } from '../playtest/variablePaths';
import { findOption, readListNumber, readNumber, simplify, splitNumber } from './names';
import {
    getActiveEvents, getPlayerSettlement, showArmy, showBuildings, showCharacter, showEvent, showMarket, showMessageLog,
    showNeighbours, showResearch, showSettlementHeader, showStatus, showTopBar, showTutorial, showUnread,
} from './screens';
import { CliError } from './session';

// ─── Finding things by name ───────────────────────────────────────────────────

const settlementOf = game => getPlayerSettlement(game);
const buildingOptions = buildings => buildings.map(building => ({ names: [titleCase(building.id !== building.name ? building.id : building.displayName), building.displayName, building.name], value: building.id }));
/** The screen shows only unlocked buildings, so those come first: "coal mine" on the Mountains is the one you have */
function findBuilding(game, typed) {
    const all = settlementOf(game).getBuildings();
    const shown = buildingOptions(all.filter(({ unlocked }) => unlocked));
    const isShown = shown.some(({ names }) => names.some(name => simplify(name).includes(simplify(typed))));
    return findOption(typed, isShown ? shown : buildingOptions(all), 'building');
}
const resourceOptions = list => list.map(resource => ({ names: [resource.name], value: resource.name }));
const findAnyResource = (typed) => findOption(typed, resourceOptions(Object.values(Resources)), 'good');
const findUnit = typed => findOption(typed, MilitaryUnits.allUnitNames.map(name => ({ names: [name], value: name })), 'kind of soldier');
/** The arguments of playerActions.arm/disarm for a move of moves.js */
const unitMove = (game, { unit, amount }) => ({ settlement: settlementOf(game), unit: Object.values(Resources).find(({ name }) => name === unit), amount });
/** Why an event has nothing to choose (play test round 4: `choose 3` after the raid seemed to do nothing) */
function whyNoChoice(event) {
    if (event.occurrence.battle) return 'is a battle: see "options battle"';
    if (event.appliedChoice) return `was answered already: you chose "${event.appliedChoice.name}". It only stays until it ends, nothing more to choose`;
    return `has no choices${event.read ? '' : '. Close it with: read'}`;
}
const researchItems = game => Object.values(game.playerCharacter.faction.researchTree).flat();
const findEvent = (game, typed) => findOption(typed, getActiveEvents(game).map(event => ({ names: [event.name], value: event })), 'event going on');

function findTrait(game, typed) {
    const options = Object.entries(game.playerCharacter.traitGroups).flatMap(([group, { choices }]) =>
        choices.map((Trait, index) => ({ names: [new Trait().name], value: { group, index } })));
    return findOption(typed, options, 'trait');
}

/** The single event that is waiting for something, or the one that was named */
function pickEvent(game, words, isWaiting, whyNot = () => null) {
    if (words.length > 0) return findEvent(game, words.join(' '));
    const waiting = getActiveEvents(game).filter(isWaiting);
    if (waiting.length === 1) return waiting[0];
    // Why the events that are going on are not waiting for it
    const reasons = getActiveEvents(game).map(event => [event.name, whyNot(event)]).filter(([, reason]) => reason).map(([name, reason]) => `"${name}" ${reason}`);
    if (waiting.length === 0) throw new CliError(`No event is waiting for that${reasons.length > 0 ? `: ${reasons.join('; ')}` : ''}`);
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
        // The game moves as many people as it can, which can be fewer than asked: say how many it were
        report: (game, [{ type, building: id, amount }]) => {
            const settlement = settlementOf(game);
            const building = settlement.getBuildingById(id);
            const before = building.filledJobs.currentValue;
            return () => {
                const after = building.filledJobs.currentValue;
                const now = `${titleCase(building.displayName)} has ${after}/${building.totalJobs.currentValue} workers now.`;
                const moved = Math.abs(after - before);
                if (moved === amount) return `Done. ${now}`;
                const why = type === 'removeWorkers' ? `only ${before} worked there`
                    : settlement.unemployed.currentValue <= 0 ? 'nobody else was unemployed' : 'there were no more empty jobs';
                return `Only ${moved} of the ${amount} people could be ${type === 'addWorkers' ? 'put to work' : 'taken away'}, as ${why}. ${now}`;
            };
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
        usage: `${type} <good> <amount>, or: ${type} <good> 0`,
        help: `${titleCase(type)} more on the market each day, per inhabitant (one click of the ${titleCase(type)} button is 0.01). `
            + (type === 'buy' ? 'Buying more first sells less, if you sell this, and what is left of the amount is bought: "buy coal 0.3" while selling 0.1 buys 0.2. ' : 'Selling more first buys less, if you buy this, and what is left of the amount is sold: "sell coal 0.3" while buying 0.1 sells 0.2. ')
            + `"${type} <good> 0" stops ${type === 'buy' ? 'buying' : 'selling'} it.`,
        toMoves: (game, words) => {
            const { name, number } = splitNumber(words);
            const { market } = settlementOf(game);
            const resource = findOption(name, resourceOptions(market.marketResources.map(({ resource }) => resource)), 'good on the market');
            const { value } = readNumber(number, 'The amount');
            const verb = type === 'buy' ? 'buying' : 'selling';
            if (value < 0) throw new CliError(`The amount has to be above 0. To stop ${verb}, type: ${type} ${resource} 0`);
            if (value > 0) return [{ type, resource, amount: value }];
            // 0: the other button takes it down to 0, as buying first sells less and the other way round. The base value
            // counts, as the game's market does: while you are bankrupt what you buy is 0, but it comes back later.
            const marketResource = market.marketResources.find(({ resource: { name } }) => name === resource);
            const current = (type === 'buy' ? marketResource.buyProp : marketResource.desiredSellProp).baseValue;
            if (current === 0) throw new CliError(`You aren't ${verb} ${resource}`);
            return [{ type: type === 'buy' ? 'sell' : 'buy', resource, amount: current }];
        },
        // The amount is added to what you buy or sell already, so say what it comes to (question 82). The base values,
        // as the market screen shows what was chosen also while you are bankrupt
        report: (game, [{ resource }]) => {
            const { buyProp, desiredSellProp } = settlementOf(game).market.marketResources.find(({ resource: { name } }) => name === resource);
            const chosen = variable => Math.min(variable.baseValue, variable.max.currentValue); // It can't go past its maximum
            const describe = () => {
                const net = roundNumber(chosen(buyProp) - chosen(desiredSellProp), 6);
                return net === 0 ? null : { verb: net > 0 ? 'buying' : 'selling', amount: roundNumber(Math.abs(net), 4) };
            };
            const before = describe();
            return () => {
                const after = describe();
                const was = !before ? 'was neither buying nor selling it'
                    : after && after.verb === before.verb ? `was ${before.amount}` : `was ${before.verb} ${before.amount}`;
                return after ? `Now ${after.verb} ${after.amount} ${resource} per inhabitant per day (${was}).`
                    : `Now neither buying nor selling ${resource} (${was}).`;
            };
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
        // The warning of the trade screen, when you give much more than you get (question 65)
        report: (game, [{ offer, request, offerAmount, requestAmount }]) => {
            const resource = name => Object.values(Resources).find(({ name: other }) => other === name);
            const warning = getTradeWarning(game, { offerResource: resource(offer), offerAmount, requestResource: resource(request), requestAmount });
            return () => (warning ? `Done. Warning: ${warning}.` : 'Done.');
        },
    },
    'cancel-trade': {
        usage: 'cancel-trade <number>',
        help: 'End one of your trade agreements, by its number in "neighbours"',
        toMoves: (game, [number]) => {
            if (game.tradeAgreements.length === 0) throw new CliError('You have no trade agreements');
            return [{ type: 'cancelTrade', index: readListNumber(number, 'The number of the agreement', game.tradeAgreements.length) }];
        },
    },
    ...Object.fromEntries([
        ['arm', 'Make people soldiers, with weapons from the stock'],
        ['disarm', 'Make soldiers civilians again, and put their weapons back. What doesn\'t fit in the storage is sold as overflow, as far as the trade limit allows, and the rest is lost'],
    ].map(([type, help]) => [type, {
        usage: `${type} <kind of soldier> [N]`, help,
        toMoves: (game, words) => {
            const { name, number } = splitNumber(words, '1');
            return [{ type, unit: findUnit(name), amount: readNumber(number, 'The number of soldiers').value }];
        },
        // What comes back, and what of it doesn't fit, as the tooltip of the button says before (play test round 4)
        ...(type === 'disarm' && { report: (game, [move]) => {
            const promise = describeDisarm(game, unitMove(game, move));
            return () => (promise ? `Done: ${promise}.` : 'Done.');
        } }),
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
            const event = pickEvent(game, name ? [name] : [], other => getEventChoices(other).length > 0, whyNoChoice);
            if (getEventChoices(event).length === 0) throw new CliError(`"${event.name}" ${whyNoChoice(event)}`);
            const index = readListNumber(number, 'The number of the choice', getEventChoices(event).length);
            return [...(event.read ? [] : [{ type: 'readEvent', event: event.name }]), { type: 'chooseForEvent', event: event.name, index }];
        },
    },
    battle: {
        usage: 'battle <move>, or: battle close',
        help: 'Your move in a battle, e.g. "battle skirmish", "battle move in", "battle manoeuvre", "battle clash" or "battle flee". "battle close" closes the report at the end. "options battle" says what each move does, and its chances.',
        toMoves: (game, words) => {
            const event = pickEvent(game, [], other => other.occurrence.battle);
            if (words.length === 1 && simplify(words[0]) === 'close') return [{ type: 'closeBattleReport', event: event.name }];
            const moves = getBattleMoves(event);
            if (moves.length === 0) throw new CliError('The battle is over. Close the report with: battle close');
            return [{ type: 'battleMove', event: event.name, move: findOption(words.join(' '), ALL_BATTLE_MOVES.map(move => ({ names: [move.replace('_', ' ')], value: move })), 'move') }]; // The game says why one of the other phase can't be done now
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
            + 'A path can go on into the tooltip: "happiness/happiness from food", "food market sell price/market sell price factor".',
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
    // Your own settlement first: the others start with their name
    const others = game.settlements.slice(1).map(({ name }) => `${name.toLowerCase()}/`);
    const inTooltip = text.includes('/') ? findInTooltip(game, text, others) : {};
    const sameName = findVariable(game, text) ? [] : findAllByShownName(game, text, others);
    if (sameName.length > 1) { // "Health from coal" is in the tooltip of health twice: what it adds, and what it multiplies by
        return `${sameName.length} numbers are called "${text}":\n${sameName.map(({ path, variable }) => `${path}\n${inspectVariable(variable, { depth: Number(depth) })}`).join('\n')}`;
    }
    let found = findVariable(game, text) || findByShownName(game, text, others) || inTooltip.found;
    if (!found) {
        const allPaths = searchPaths(game, text);
        const ownPaths = allPaths.filter(path => !others.some(prefix => path.startsWith(prefix)));
        const preferred = ownPaths.length > 0 ? ownPaths : allPaths;
        // "food/amount": the paths that end with what was typed
        const typedEnd = text.split('/').map(simplify).join('/');
        const ending = preferred.filter(path => path.split('/').map(simplify).join('/').endsWith(typedEnd));
        const paths = ending.length > 0 ? ending : preferred;
        if (paths.length === 0 && inTooltip.hint) throw new CliError(inTooltip.hint);
        if (paths.length === 0) return inspectEvent(game, text);
        if (paths.length > 1 && !paths.some(path => simplify(path.split('/').pop()) === simplify(text))) {
            return `"${text}" could be:\n${paths.slice(0, 30).map(path => `  ${path}`).join('\n')}${paths.length > 30 ? `\n  ... and ${paths.length - 30} more` : ''}`;
        }
        found = findVariable(game, paths.find(path => simplify(path.split('/').pop()) === simplify(text)) || paths[0]);
    }
    return `${found.path}\n${inspectVariable(found.variable, { depth: Number(depth) })}`;
}

/**
 * The number on screen (or in a tooltip) of your settlement whose name is what was typed, or starts with it if only one
 * does: "food ration" is "Food ration (% of ideal)", not "Actual food ration". Numbers with a path come first, then
 * those that are only in a tooltip ("Happiness from food").
 */
function findByShownName(game, text, others) {
    const typed = simplify(text);
    const own = list => list.filter(({ path }) => !others.some(prefix => path.startsWith(prefix)));
    for (const list of [listVisibleVariables, listShownVariables]) {
        const entries = own(list(game));
        for (const test of [name => name === typed, name => name.startsWith(typed)]) {
            const found = entries.filter(({ variable }) => test(simplify(variable.name)));
            if (found.length === 1) return found[0];
        }
    }
    return null;
}

/** All numbers only in a tooltip of your settlement that are called exactly what was typed, if no number with a path is */
function findAllByShownName(game, text, others) {
    const sameName = list => list.filter(({ path, variable }) => !others.some(prefix => path.startsWith(prefix)) && simplify(variable.name) === simplify(text));
    return sameName(listVisibleVariables(game)).length > 0 ? [] : sameName(listShownVariables(game));
}

/**
 * A path that starts with a name on screen and goes on into the tooltips: "food market sell price/market sell price factor".
 * @returns {{ found?: { path: string, variable: Variable }, hint?: string }} the hint if the start was found but not the rest
 */
function findInTooltip(game, text, others) {
    const parts = text.split('/').filter(part => part.trim());
    for (let length = parts.length - 1; length > 0; length--) {
        const startText = parts.slice(0, length).join('/');
        const start = findVariable(game, startText) || findByShownName(game, startText, others);
        if (!start) continue;
        const found = followTooltips(start, parts.slice(length));
        if (found) return { found };
        const names = readTooltip(start.variable).lines.flatMap(line => line.variables).map(variable => variable.name);
        return { hint: `"${startText}" is ${start.path}, but "${parts.slice(length).join('/')}" is not in its tooltips. `
            + (names.length > 0 ? `Its tooltip has: ${names.join(', ')}` : 'Its tooltip has no numbers to go on to') };
    }
    return {};
}

/** Events aren't Variables, but some have a tooltip on screen, like "Harvest this year" in the top bar */
function inspectEvent(game, text) {
    const events = [game.harvestEvent, ...getPlayerSettlement(game).settlementEvents];
    const event = events.find(({ name }) => simplify(name).includes(simplify(text)));
    if (!event) throw new CliError(`Nothing is called "${text}". Try one word, or: inspect --list`);
    return event.getText().map(line => elementToText(line).trim()).join('\n');
}

/** The commands as they were typed, by day as the game shows it. Older game files have only the moves. */
function showHistory({ game, file }) {
    const dayText = day => game.gameClock.timeTranslator(day).text;
    // One line per command, with its moves (`choose` reads the event first). Older files don't mark the moves that continue a command
    const continues = (step, previous) => step.continues || (previous && step.command && step.move.type === 'chooseForEvent' && previous.move.type === 'readEvent'
        && previous.move.event === step.move.event && previous.day === step.day && previous.command === step.command);
    const commands = [];
    file.steps.forEach((step, i) => {
        if (commands.length > 0 && continues(step, file.steps[i - 1])) commands[commands.length - 1].push(step);
        else commands.push([step]);
    });
    const lines = commands.map(steps => {
        const [{ day, move, command }] = steps;
        const refused = steps.find(step => step.refused)?.refused;
        return `${dayText(day)}: ${command || describeMove(game, move)}${refused ? ` (refused: ${refused})` : ''}`;
    });
    return [...lines, `Now: ${dayText(file.day)}`].join('\n');
}
/** A move of playtest/moves.js in words: choices counted from 1 as `choose` does, buildings by the name the player sees now */
function describeMove(game, { type, ...params }) {
    if (type === 'chooseForEvent') return `choose ${params.index + 1} (${params.event})`;
    const building = params.building !== undefined && settlementOf(game).getBuildingById(params.building);
    const shown = building ? { ...params, building: building.displayName } : params;
    return `${type} ${Object.values(shown).join(' ')}`;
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
        const descriptions = getBattleMoves(event).length > 0 ? describeBattleMoves(event.occurrence.battle, event.describeFleeing?.()) : {};
        // What each move does, as the tooltips of its button say (question 86)
        const describe = move => `${descriptions[move].name}: ${descriptions[move].lines.map(({ text, vars }) => fillInVariables(text, vars)).join(' ')}`;
        (getBattleMoves(event).length > 0 ? ALL_BATTLE_MOVES : []).forEach(move => add(`battle ${move.replace('_', ' ')}  (${describe(move)})`, { type: 'battleMove', event: event.name, move }));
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
    getMarketGoods(settlement).forEach(({ resource: { name } }) => ['buy', 'sell'].forEach(type => add(`${type} ${name} 0.01`, { type, resource: name, amount: 0.01 })));
    MilitaryUnits.allUnitNames.forEach(unit => {
        add(`arm ${unit} 1`, { type: 'arm', unit, amount: 1 });
        if (settlement.resourceStorages.some(({ resource, amount }) => resource.name === unit && amount.currentValue > 0)) {
            const move = { type: 'disarm', unit, amount: 1 };
            add(`disarm ${unit} 1  (${describeDisarm(game, unitMove(game, move))})`, move);
        }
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
    const showAdvance = !filter || 'advance'.includes(simplify(filter));
    return [
        ...(showAdvance ? [reason ? `advance: ${reason}` : 'advance: yes'] : []),
        `You can:\n${lines.yes.join('\n') || '  nothing'}`,
        `You can't:\n${lines.no.join('\n') || '  nothing'}`,
        'Trade agreements: see "neighbours" and "help trade". Names: "help rename".',
    ].join('\n');
}

// ─── Help ─────────────────────────────────────────────────────────────────────

export const TUTORIAL_INTRO = `This is the tutorial of the game. On the command line:
- Hovering over a number to see its tooltip is: inspect <name>. Opening the tooltips inside it is: inspect <name> --depth 2
- Buttons are commands; "options" lists what you can do now, and why the rest isn't possible.
- Time only passes with "advance". It stops for messages and events, which you close with "read", and at a new season.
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
        help: 'Let N days pass (default 1). Stops early when a message or event comes up, or a new season begins (a year is 12 days, each season 3; coal need changes with the season). --until-event goes on until something happens (at most 120 days).',
    },
    help: { usage: 'help [command]', help: 'All commands, or more about one' },
};

/** Days that "advance --until-event" goes on at most */
export const MAX_DAYS_UNTIL_EVENT = 120;

export { showEvent, showUnread, showTopBar, showSettlementHeader };
