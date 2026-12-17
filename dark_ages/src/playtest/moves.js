/**
 * Everything a player can do, as plain objects such as { type: 'build', building: 'farm' }, so that a game can be written
 * down and played again. This copies the rules that only the UI has now (when a button is enabled). Once there is a
 * module for the actions of a player, this is the only file here that should change.
 */
import { Cultures, getAllowedReligions } from '../game_logic/character';
import { TradeAgreement, npcWillAcceptTrade } from '../game_logic/diplomacy';
import { Roads } from '../game_logic/settlement/building';
import { MilitaryUnits } from '../game_logic/settlement/military';
import { Resources } from '../game_logic/settlement/resource';
import { readPromisedChanges } from './changeChecks';

const MAX_TRADE_AGREEMENTS = 2;
const getPlayerSettlement = game => game.settlements[0];
const getUnlockedBuildings = game => getPlayerSettlement(game).getBuildings().filter(({ unlocked }) => unlocked);
const findByName = (list, name) => list.find(item => item.name === name);
const getStorage = (settlement, resource) => settlement.resourceStorages.find(storage => storage.resource === resource);
const findResource = name => findByName(Object.values(Resources), name);
const isProduced = (settlement, resource) => settlement.resourceBuildings.some(building => building.outputResource === resource && building.unlocked);
const getOpenEvents = game => getPlayerSettlement(game).settlementEvents.filter(event => event.isActive() && !event.choiceApplied);
const getBattles = game => getPlayerSettlement(game).settlementEvents.filter(event => event._battleState);
const findEvent = (game, name) => findByName(getPlayerSettlement(game).settlementEvents, name);
const NOTHING = {}; // It shouldn't change the stock, gold or population

/** For moves that work on a building the player can see. */
const onBuilding = prepare => (context, { building: name, ...params }) => {
    const building = findByName(getUnlockedBuildings(context.game), name);
    return building ? prepare(context, building, params) : null;
};
const listBuildings = ({ game }) => getUnlockedBuildings(game).map(({ name }) => ({ building: name }));
const combine = (list, amounts) => list.flatMap(params => amounts.map(amount => ({ ...params, amount })));

/**
 * Per type:
 * - list({ game, getChoices }) returns the parameters that are worth trying now, allowed or not
 * - prepare({ game, getChoices }, parameters) returns null if there is no such button now, or
 *   { isAllowed, changes, run }. `changes` is what the player is told, see checkAction().
 * - refuses: whether the game itself refuses the move when it is not allowed. For the others only the button does.
 */
const MOVES = {
    build: {
        refuses: true,
        list: listBuildings,
        prepare: onBuilding(({ game }, building) => {
            const settlement = getPlayerSettlement(game);
            return {
                isAllowed: building.canBuild(settlement.resourceStorages),
                changes: readPromisedChanges(building.getBuildText(settlement.resourceStorages)),
                run: () => settlement.addToBuildingSize(building, 1),
            };
        }),
    },
    demolish: {
        list: listBuildings,
        prepare: onBuilding(({ game }, building) => ({
            isAllowed: building.size.currentValue > 0,
            changes: NOTHING,
            run: () => getPlayerSettlement(game).addToBuildingSize(building, -1),
        })),
    },
    upgrade: {
        refuses: true,
        list: listBuildings,
        prepare: onBuilding(({ game }, building) => {
            const settlement = getPlayerSettlement(game);
            return {
                isAllowed: building.canUpgrade(settlement.resourceStorages),
                changes: readPromisedChanges(building.getUpgradeText(settlement.resourceStorages)),
                run: () => settlement.upgradeBuilding(building, 1),
            };
        }),
    },
    downgrade: {
        refuses: true,
        list: listBuildings,
        prepare: onBuilding(({ game }, building) => {
            const settlement = getPlayerSettlement(game);
            return { isAllowed: building.canDowngrade(settlement.resourceStorages), changes: NOTHING, run: () => settlement.upgradeBuilding(building, -1) };
        }),
    },
    workers: {
        list: context => combine(listBuildings(context), [1, 5, 10, -1, -5, -10]),
        prepare: onBuilding(({ game }, building, { amount }) => {
            if (!building.filledJobs) return null;
            const settlement = getPlayerSettlement(game);
            return {
                isAllowed: amount > 0 ? building.totalJobs.currentValue > 0 && settlement.unemployed.currentValue > 0 : building.filledJobs.currentValue > 0,
                changes: NOTHING,
                run: () => settlement.addWorkersToBuilding(building, amount),
            };
        }),
    },
    'auto-assign': {
        list: () => [{ on: true }, { on: false }],
        prepare: ({ game }, { on }) => {
            const settlement = getPlayerSettlement(game);
            return {
                isAllowed: Boolean(settlement.autoManageUnemployed) !== on,
                changes: NOTHING,
                run: () => {
                    settlement.autoManageUnemployed = on;
                    if (on) settlement.adjustJobs();
                },
            };
        },
    },
    ration: {
        list: ({ game }) => combine(getPlayerSettlement(game).rationResources.map(({ name }) => ({ resource: name })), [0.1, 0.05, 0.01, -0.01, -0.05, -0.1]),
        prepare: ({ game }, { resource: name, amount }) => {
            const settlement = getPlayerSettlement(game);
            const i = settlement.rationResources.findIndex(resource => resource.name === name);
            if (i < 0 || !isProduced(settlement, settlement.rationResources[i])) return null;
            return { isAllowed: true, changes: NOTHING, run: () => settlement.addToDesiredRation(settlement.rationsDemanded[i], amount) };
        },
    },
    /** A positive amount is the "buy" button, a negative amount the "sell" button. */
    trade: {
        list: ({ game }) => combine(getPlayerSettlement(game).market.marketResources.map(({ resource }) => ({ resource: resource.name })), [0.1, 0.05, 0.01, -0.01, -0.05, -0.1]),
        prepare: ({ game }, { resource: name, amount }) => {
            const settlement = getPlayerSettlement(game);
            const marketResource = settlement.market.marketResources.find(({ resource }) => resource.name === name);
            if (!marketResource || !isProduced(settlement, marketResource.resource) || settlement.getBuildingByName(Roads.name).size.currentValue === 0) return null;
            const { buyProp, desiredSellProp } = marketResource;
            return {
                isAllowed: true,
                changes: NOTHING,
                run: () => { // Same as SettlementComponent.buyFromMarket()
                    const isBuying = amount > 0
                        ? buyProp.currentValue > 0 || desiredSellProp.currentValue === 0
                        : !(desiredSellProp.currentValue > 0 || buyProp.currentValue === 0);
                    if (isBuying) buyProp.setNewBaseValue(buyProp.baseValue + amount, 'set by player');
                    else desiredSellProp.setNewBaseValue(desiredSellProp.baseValue - amount, 'set by player');
                },
            };
        },
    },
    research: {
        refuses: true,
        list: ({ game }) => Object.values(game.playerCharacter.faction.researchTree)
            .map(items => items.find(({ researched }) => !researched)).filter(item => item).map(({ name }) => ({ name })),
        prepare: ({ game }, { name }) => {
            const { faction } = game.playerCharacter;
            const item = findByName(Object.values(faction.researchTree).flat(), name);
            return { isAllowed: faction.canResearch(item), changes: { research: -item.researchCost }, run: () => faction.activateResearch(item) };
        },
    },
    arm: {
        refuses: true,
        list: () => combine(Object.keys(MilitaryUnits.weaponCosts).map(unit => ({ unit })), [1, 5]),
        prepare: ({ game }, { unit, amount }) => {
            const settlement = getPlayerSettlement(game);
            const cost = MilitaryUnits.weaponCosts[unit];
            const weapon = getStorage(settlement, Resources[cost.resourceName]);
            return {
                isAllowed: settlement.populationSizeExternal.currentValue - settlement.soldiers.currentValue >= amount && weapon.amount.baseValue >= amount * cost.amount,
                changes: { [weapon.resource.name]: -amount * cost.amount, [unit]: amount },
                run: () => settlement.armSoldiers(findResource(unit), amount),
            };
        },
    },
    disarm: {
        refuses: true,
        list: () => Object.keys(MilitaryUnits.weaponCosts).map(unit => ({ unit })),
        prepare: ({ game }, { unit }) => {
            const settlement = getPlayerSettlement(game);
            const cost = MilitaryUnits.weaponCosts[unit];
            return {
                isAllowed: getStorage(settlement, findResource(unit)).amount.baseValue >= 1,
                changes: { [Resources[cost.resourceName].name]: cost.amount, [unit]: -1 },
                run: () => settlement.disarmSoldiers(findResource(unit), 1),
            };
        },
    },
    trait: {
        list: ({ game }) => Object.entries(game.playerCharacter.traitGroups).filter(([, { trait }]) => !trait)
            .flatMap(([group, { choices }]) => choices.map((_, choice) => ({ group, choice }))),
        prepare: ({ game }, { group, choice }) => {
            const { trait, choices } = game.playerCharacter.traitGroups[group];
            return { isAllowed: !trait, changes: NOTHING, run: () => game.playerCharacter.addTrait(new choices[choice]()) };
        },
    },
    culture: {
        list: () => Object.keys(Cultures).map(culture => ({ culture })),
        prepare: ({ game }, { culture }) => ({
            isAllowed: !(game.playerCharacter.culture instanceof Cultures[culture]),
            changes: NOTHING,
            run: () => game.playerCharacter.changeCulture(new Cultures[culture]()),
        }),
    },
    religion: {
        list: ({ game }) => getAllowedReligions(game.playerCharacter.culture).map((_, choice) => ({ choice })),
        prepare: ({ game }, { choice }) => {
            const Religion = getAllowedReligions(game.playerCharacter.culture)[choice];
            if (!Religion) return null;
            return {
                isAllowed: !(game.playerCharacter.religion instanceof Religion),
                changes: NOTHING,
                run: () => game.playerCharacter.changeReligion(new Religion()),
            };
        },
    },
    privilege: {
        list: ({ game }) => combine(game.playerCharacter.faction.privileges.map((_, index) => ({ index })), [1, -1]),
        prepare: ({ game }, { index, amount }) => {
            const { faction } = game.playerCharacter;
            const { num, traits } = faction.privileges[index];
            return {
                isAllowed: amount > 0 ? faction.getNumPrivileges() < faction.numPrivilegesAllowed && num < traits.length : num > 0,
                changes: NOTHING,
                run: () => faction.changePrivilegeTentatively(index, amount),
            };
        },
    },
    'confirm privileges': {
        refuses: true,
        list: () => [{}],
        prepare: ({ game }) => {
            const { faction } = game.playerCharacter;
            return { isAllowed: Boolean(faction.tentativelyChanged), changes: NOTHING, run: () => faction.confirmPrivilegeChanges() };
        },
    },
    choose: {
        list: ({ game, getChoices }) => getOpenEvents(game).flatMap(event => getChoices(event).map((_, choice) => ({ event: event.name, choice }))),
        prepare: ({ game, getChoices }, { event: name, choice: index }) => {
            const event = findEvent(game, name);
            if (!event || !event.isActive() || event.choiceApplied || event._battleState) return null;
            const choice = getChoices(event)[index];
            if (!choice) return null;
            // The text can't say how a gamble, a battle or a raid will end
            const isRandom = choice.successChance !== undefined || (name === 'bandit raid' && !choice.name.startsWith('Pay'));
            return {
                label: choice.name,
                isAllowed: true,
                changes: isRandom ? undefined : readPromisedChanges(choice.getText()),
                run: () => event.applyChoice(choice),
            };
        },
    },
    battle: {
        list: ({ game }) => getBattles(game).flatMap(event => {
            if (event._battleState.ended) return [{ event: event.name, order: 'close report' }];
            return (event._battleState.phase === 'skirmish' ? ['skirmish', 'move_in', 'flee'] : ['clash', 'manoeuvre', 'flee'])
                .map(order => ({ event: event.name, order }));
        }),
        prepare: (context, { event: name, order }) => {
            const event = findEvent(context.game, name);
            if (!event || !event._battleState) return null;
            return {
                isAllowed: MOVES.battle.list(context).some(option => option.event === name && option.order === order),
                run: () => order === 'close report' ? event.closeBattleReport() : event.advanceBattle(order),
            };
        },
    },
    'propose agreement': {
        list: ({ game }) => {
            const [player, npc] = game.settlements.map(({ resourceBuildings }) => (
                resourceBuildings.filter(({ unlocked, size }) => unlocked && size.currentValue > 0).map(({ outputResource }) => outputResource)
            ));
            return player.flatMap(offer => npc.filter(request => npcWillAcceptTrade(game.settlements[1], offer, request))
                .map(request => ({ offer: offer.name, offerAmount: 5, request: request.name, requestAmount: 5 })));
        },
        prepare: ({ game }, { offer, offerAmount, request, requestAmount }) => ({
            isAllowed: game.tradeAgreements.length < MAX_TRADE_AGREEMENTS && npcWillAcceptTrade(game.settlements[1], findResource(offer), findResource(request)),
            changes: NOTHING,
            run: () => game.tradeAgreements.push(new TradeAgreement({
                fromSettlement: getPlayerSettlement(game), toSettlement: game.settlements[1],
                fromResource: findResource(offer), fromAmount: offerAmount, toResource: findResource(request), toAmount: requestAmount,
                gameClock: game.gameClock,
                onCancel: (agreement, reason) => {
                    game.addGameMessage(`Trade agreement cancelled: ${reason}.`);
                    game.tradeAgreements = game.tradeAgreements.filter(other => other !== agreement);
                },
            })),
        }),
    },
    'cancel agreement': {
        list: ({ game }) => game.tradeAgreements.map((_, index) => ({ index })),
        prepare: ({ game }, { index }) => {
            const agreement = game.tradeAgreements[index];
            return agreement ? { isAllowed: true, changes: NOTHING, run: () => agreement.cancel('you ended it') } : null;
        },
    },
};

export const MOVE_TYPES = Object.keys(MOVES);

/** @param {object} context { game, getChoices(event) } */
export function listMoves(context, type) {
    return MOVES[type].list(context).map(params => ({ type, ...params }));
}

/**
 * Get a move ready. Returns null if it can't even be tried now, or { name, isAllowed, refuses, changes, run }, which fits
 * GameChecker.act(move, move.run).
 */
export function prepareMove(context, { type, ...params }) {
    const move = MOVES[type].prepare(context, params);
    if (!move) return null;
    const name = [type, ...Object.entries(params).map(([key, value]) => key === 'choice' && move.label ? move.label : value)].join(' ');
    return { name, refuses: Boolean(MOVES[type].refuses), ...move };
}
