/**
 * The moves that the random player can make: playerActions, but with names instead of objects, such as
 * { type: 'build', building: 'farm' }. So a list of moves can be saved, read and played again.
 */
import { Cultures, LEADER_PRESETS, getAllowedReligions } from '../game_logic/character';
import { getBattleMoves, getEventChoices, getTradeGoods, playerActions } from '../game_logic/playerActions';
import { MilitaryUnits } from '../game_logic/settlement/military';
import { Resources } from '../game_logic/settlement/resource';
import { readPromisedChanges } from './changeChecks';

const getSettlement = game => game.settlements[0];
const findByName = (list, name) => list.find(item => item.name === name);
const findResource = name => findByName(Object.values(Resources), name);
const toNames = list => list.map(({ name }) => name);
/** All combinations of a value for each key */
const combine = options => Object.entries(options).reduce(
    (combinations, [key, values]) => combinations.flatMap(params => values.map(value => ({ ...params, [key]: value }))), [{}]
);
/** By id, which is the name unless there are two of a kind (the coal mine of the Mountains) */
const listBuildings = game => getSettlement(game).getBuildings().filter(({ unlocked }) => unlocked).map(({ id }) => id);
const listTradable = game => getSettlement(game).market.marketResources.map(({ resource }) => resource.name);
const getResearchLists = game => Object.values(game.playerCharacter.faction.researchTree);
const findEvent = (game, name) => findByName(getSettlement(game).settlementEvents, name);

const findBuilding = (game, { building, ...params }) => {
    const found = getSettlement(game).getBuildingById(building);
    return found && { settlement: getSettlement(game), building: found, ...params };
};
const findTraded = (game, { resource, amount }) => ({ settlement: getSettlement(game), resource: findResource(resource), amount });
const findUnit = (game, { unit, amount }) => ({ settlement: getSettlement(game), unit: findResource(unit), amount });
const NOTHING = () => ({}); // It shouldn't change the stock, gold or population

/** What arming changes, as { name of the resource: change } */
function getArmChanges({ unit, amount }, direction) {
    const cost = MilitaryUnits.weaponCosts[unit.name];
    return { [Resources[cost.resourceName].name]: -direction * amount * cost.amount, [unit.name]: direction * amount };
}

/** What disarming promises: only what fits in the storage comes back into the stock, the rest is overflow (describeDisarm) */
function getDisarmChanges(args) {
    const { resource, amount, doesNotFit } = args.settlement.army.describeDisarm(args.unit, args.amount);
    return { ...getArmChanges(args, -1), [resource.name]: amount - doesNotFit };
}

/**
 * For each of the playerActions:
 * - list(game) returns the parameters that are worth trying now, allowed or not
 * - getArgs(game, parameters) returns what the action needs, or nothing if it doesn't exist (anymore)
 * - getChanges(args) returns what the player is told it changes, see checkAction(). Nothing if that can't be known.
 */
const MOVES = {
    build: {
        list: game => combine({ building: listBuildings(game) }),
        getArgs: findBuilding,
        getChanges: ({ settlement, building }) => readPromisedChanges(building.getBuildText(settlement.resourceStorages)),
    },
    demolish: { list: game => combine({ building: listBuildings(game) }), getArgs: findBuilding, getChanges: NOTHING },
    upgrade: {
        list: game => combine({ building: listBuildings(game) }),
        getArgs: findBuilding,
        getChanges: ({ settlement, building }) => readPromisedChanges(building.getUpgradeText(settlement.resourceStorages)),
    },
    downgrade: {
        list: game => combine({ building: listBuildings(game) }),
        getArgs: findBuilding,
        getChanges: ({ settlement, building }) => readPromisedChanges(building.getDowngradeText(settlement.resourceStorages)),
    },
    addWorkers: { list: game => combine({ building: listBuildings(game), amount: [1, 5, 10] }), getArgs: findBuilding, getChanges: NOTHING },
    removeWorkers: { list: game => combine({ building: listBuildings(game), amount: [1, 5, 10] }), getArgs: findBuilding, getChanges: NOTHING },
    setAutoAssign: { list: game => [{ on: !getSettlement(game).autoManageUnemployed }], getArgs: (game, { on }) => ({ settlement: getSettlement(game), on }), getChanges: NOTHING },
    changeRation: {
        list: game => combine({ resource: toNames(getSettlement(game).rationResources), change: [0.1, 0.05, 0.01, -0.01, -0.05, -0.1] }),
        getArgs: (game, { resource, change }) => ({ settlement: getSettlement(game), resource: findResource(resource), change }),
        getChanges: NOTHING,
    },
    buy: { list: game => combine({ resource: listTradable(game), amount: [0.1, 0.05, 0.01] }), getArgs: findTraded, getChanges: NOTHING },
    sell: { list: game => combine({ resource: listTradable(game), amount: [0.1, 0.05, 0.01] }), getArgs: findTraded, getChanges: NOTHING },
    proposeTrade: {
        list: game => combine({ offer: toNames(getTradeGoods(getSettlement(game))), request: toNames(getTradeGoods(game.settlements[1])), offerAmount: [5, 40], requestAmount: [5, 40] }),
        getArgs: (game, { offer, request, offerAmount, requestAmount }) => (
            { settlement: game.settlements[1], offerResource: findResource(offer), offerAmount, requestResource: findResource(request), requestAmount }
        ),
        getChanges: NOTHING,
    },
    cancelTrade: {
        list: game => game.tradeAgreements.map((_, index) => ({ index })),
        getArgs: (game, { index }) => game.tradeAgreements[index] && { agreement: game.tradeAgreements[index] },
        getChanges: NOTHING,
    },
    arm: { list: () => combine({ unit: MilitaryUnits.allUnitNames, amount: [1, 5] }), getArgs: findUnit, getChanges: args => getArmChanges(args, 1) },
    disarm: { list: () => combine({ unit: MilitaryUnits.allUnitNames, amount: [1] }), getArgs: findUnit, getChanges: getDisarmChanges },
    research: {
        list: game => combine({ name: toNames(getResearchLists(game).map(list => list.find(({ researched }) => !researched)).filter(Boolean)) }),
        getArgs: (game, { name }) => ({ research: findByName(getResearchLists(game).flat(), name) }),
        getChanges: ({ research }) => ({ research: -research.researchCost }),
    },
    chooseTrait: {
        list: game => Object.entries(game.playerCharacter.traitGroups).flatMap(([group, { choices, trait }]) => (
            choices.map((_, index) => ({ group, index })).filter(({ index }) => !(trait instanceof choices[index]))
        )),
        getArgs: (game, { group, index }) => ({ character: game.playerCharacter, trait: new game.playerCharacter.traitGroups[group].choices[index]() }),
        getChanges: NOTHING,
    },
    chooseCulture: {
        list: game => combine({ culture: Object.keys(Cultures).filter(key => !(game.playerCharacter.culture instanceof Cultures[key])) }),
        getArgs: (game, { culture }) => ({ character: game.playerCharacter, culture: new Cultures[culture]() }),
        getChanges: NOTHING,
    },
    chooseReligion: {
        list: game => getAllowedReligions(game.playerCharacter.culture).map((Religion, index) => ({ index, isOld: game.playerCharacter.religion instanceof Religion }))
            .filter(({ isOld }) => !isOld).map(({ index }) => ({ index })),
        getArgs: (game, { index }) => {
            const Religion = getAllowedReligions(game.playerCharacter.culture)[index];
            return Religion && { character: game.playerCharacter, religion: new Religion() };
        },
        getChanges: NOTHING,
    },
    changePrivilege: {
        list: game => combine({ index: game.playerCharacter.faction.privileges.map((_, index) => index), change: [1, -1] }),
        getArgs: (game, { index, change }) => {
            const { faction } = game.playerCharacter;
            return { faction, privilege: faction.privileges[index], change };
        },
        getChanges: NOTHING,
    },
    confirmPrivileges: { list: () => [{}], getArgs: game => ({ faction: game.playerCharacter.faction }), getChanges: NOTHING },
    choosePreset: {
        list: () => combine({ preset: toNames(LEADER_PRESETS) }),
        getArgs: (game, { preset }) => ({ character: game.playerCharacter, preset: findByName(LEADER_PRESETS, preset) }),
        getChanges: NOTHING,
    },
    renameSettlement: { list: () => [{ name: 'New name' }], getArgs: (game, { name }) => ({ settlement: getSettlement(game), name }), getChanges: NOTHING },
    renameCharacter: { list: () => [{ name: 'New name' }], getArgs: (game, { name }) => ({ character: game.playerCharacter, name }), getChanges: NOTHING },
    renameFaction: { list: () => [{ name: 'New name' }], getArgs: (game, { name }) => ({ faction: game.playerCharacter.faction, name }), getChanges: NOTHING },
    readMessage: { list: () => [{}], getArgs: () => ({}), getChanges: NOTHING },
    readEvent: {
        list: game => getSettlement(game).settlementEvents.filter(event => event.isActive()).map(({ name }) => ({ event: name })),
        getArgs: (game, { event }) => ({ event: findEvent(game, event) }),
        getChanges: NOTHING,
    },
    chooseForEvent: {
        // By number, as the names have numbers in them that depend on the rest of the game
        list: game => getSettlement(game).settlementEvents.flatMap(event => getEventChoices(event).map((_, index) => ({ event: event.name, index }))),
        getArgs: (game, { event: name, index }) => {
            const event = findEvent(game, name);
            const choice = getEventChoices(event)[index];
            return choice && { event, choice: choice.name };
        },
        getChanges: ({ event, choice: name }) => {
            const choice = findByName(getEventChoices(event), name);
            // The text can't say how a gamble, a battle or a raid will end
            const isUnknown = choice.successChance !== undefined || (event.name === 'bandit raid' && !name.startsWith('Pay'));
            return isUnknown ? undefined : readPromisedChanges(choice.getText());
        },
    },
    battleMove: {
        list: game => getSettlement(game).settlementEvents.flatMap(event => getBattleMoves(event).map(move => ({ event: event.name, move }))),
        getArgs: (game, { event, move }) => ({ event: findEvent(game, event), move }),
        getChanges: () => undefined,
    },
    closeBattleReport: {
        list: game => getSettlement(game).settlementEvents.filter(event => event.occurrence.battle).map(({ name }) => ({ event: name })),
        getArgs: (game, { event }) => ({ event: findEvent(game, event) }),
        getChanges: NOTHING,
    },
};

/** All moves of this type that are worth trying now, allowed or not */
export function listMoves(game, type) {
    return MOVES[type].list(game).map(params => ({ type, ...params }));
}

/**
 * Get a move ready. Returns null if it isn't there (anymore), or { name, isAllowed, reason, changes, run }, which fits
 * GameChecker.act(move, move.run). `reason` says why it isn't allowed.
 */
export function prepareMove(game, { type, ...params }) {
    const args = MOVES[type].getArgs(game, params);
    if (!args) return null;
    const { allowed: isAllowed, reason } = playerActions[type].can(game, args);
    return {
        name: [type, ...Object.values(params), ...(args.choice ? [`"${args.choice}"`] : [])].join(' '),
        isAllowed,
        reason,
        changes: isAllowed ? MOVES[type].getChanges(args) : undefined,
        run: () => playerActions[type].do(game, args),
    };
}
