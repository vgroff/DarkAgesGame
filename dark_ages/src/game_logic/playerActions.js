/**
 * playerActions.js
 *
 * Everything the player can do, and the rules for when it is allowed. Both the UI and any other way to play use this.
 * Every action has the same shape:
 *
 *   playerActions.build.can(game, { settlement, building })   // { allowed: false, reason: 'You need 12 more wood' }
 *   playerActions.build.do(game, { settlement, building })    // Same answer. Only does it if it is allowed.
 *
 * The arguments are the game's own objects (settlements, buildings, resources...), not their names.
 * No React in here: the UI imports this, never the other way round.
 */
import { getAllowedReligions } from './character';
import { TradeAgreement, judgeForProposer, judgeTrade } from './diplomacy';
import { Roads } from './settlement/building';
import { MilitaryUnits } from './settlement/military';
import { Resources, isNoticeable } from './settlement/resource';
import { roundNumber } from './utils';

/**
 * @param refuse (game, args) => why this isn't allowed, or something falsy if it is
 * @param apply (game, args) => does it, without checking
 * @param evenDuringBattle most things have to wait until a battle is over, and can't be done after the game is over
 */
function action({ refuse, apply, evenDuringBattle = false }) {
    const can = (game, args = {}) => {
        const reason = (!evenDuringBattle && refuseWhenBusy(game)) || refuse(game, args) || null;
        return { allowed: reason === null, reason };
    };
    return {
        can,
        do: (game, args = {}) => {
            const answer = can(game, args);
            if (answer.allowed) apply(game, args);
            return answer;
        },
    };
}

// ─── Shared rules: each returns why not, or something falsy ───────────────────

function refuseWhenBusy(game) {
    if (game.isGameOver) return 'The game is over';
    const isFighting = game.settlements.some(settlement => settlement.settlementEvents.some(event => getBattle(event)));
    return isFighting && 'You are in a battle';
}
const notYours = settlement => !settlement.leader.isPlayer && `${settlement.name} is not yours`;
const notYou = character => !character.isPlayer && `${character.name} is not your character`;
const notYourFaction = faction => !faction.leader.isPlayer && `${faction.name} is not your faction`;
const badAmount = amount => !(Number.isInteger(amount) && amount > 0) && 'The amount has to be a whole number above 0';
const noName = name => !name.trim() && 'The name can\'t be empty';
const clockStopped = ({ gameClock }) => gameClock.isForceStopped() && `The clock is stopped: ${gameClock.forceStops.join(', ')}`;
const notUnlocked = building => !building.unlocked && `${building.displayName} is not unlocked yet`;
const afterDayOne = ({ gameClock }) => gameClock.currentValue > 0 && 'Only before the first day has passed';

/** @param costs pairs of [resource, amount]. Building may use the stock at the end of today, as shown (open question 37) */
function tooExpensive(settlement, costs) {
    const missing = costs
        .map(([resource, amount]) => [resource, amount - getStorage(settlement, resource).getAvailableToBuild()])
        .filter(([, amount]) => amount > 0);
    return missing.length > 0 && `You need ${missing.map(([resource, amount]) => `${roundNumber(amount)} more ${resource.name}`).join(' and ')}`;
}

// ─── Helpers, also for showing the options ────────────────────────────────────

const getStorage = (settlement, resource) => settlement.resourceStorages.find(storage => storage.resource === resource);

/** Whether there is an unlocked building for this resource. Nothing can be done with other resources. */
export function canMake(settlement, resource) {
    return settlement.resourceBuildings.some(building => building.outputResource === resource && building.unlocked);
}

/** Whether overflow of it is being sold or lost today: the Trading tab shows that, also without roads (question 54) */
export const hasOverflow = marketResource => isNoticeable(marketResource.overflowSold) || isNoticeable(marketResource.overflowLost);

/**
 * The goods that the market lists (question 66): what you can make, what you have in store, what you chose to buy or sell, and what
 * overflows. Only what you can make can be bought; the rest can only be sold.
 */
export function getMarketGoods(settlement) {
    return settlement.market.marketResources.filter(marketResource => canMake(settlement, marketResource.resource)
        || getStorage(settlement, marketResource.resource).amount.currentValue > 0
        || marketResource.buyProp.baseValue > 0 || marketResource.desiredSellProp.baseValue > 0
        || hasOverflow(marketResource));
}

/**
 * Whether the stock of a good is on the screen: if there is some, the settlement can make it, has had some before, or
 * buys or sells it (open question 72: after a raid the starting stone and bricks used to disappear, while bows that you
 * can make showed 0).
 */
export function isStockShown(settlement, storage) {
    const marketResource = settlement.market && settlement.market.marketResources.find(({ resource }) => resource === storage.resource);
    const isTraded = Boolean(marketResource) && (marketResource.buyProp.baseValue > 0 || marketResource.desiredSellProp.baseValue > 0);
    return storage.amount.currentValue !== 0 || canMake(settlement, storage.resource) || storage.heldOnce || isTraded;
}

const cantTrade = resource => (!resource.cumulates && `You can't trade ${resource.name}, as it can't be stored`)
    || (!resource.canBeTransported && `You can't trade ${resource.name}, as it can't be taken to another settlement`);

/** What a settlement can give in a trade agreement. Not housing and the like: there is never a stock to deliver from. Nor labour time. */
export function getTradeGoods(settlement) {
    return [...new Set(settlement.resourceBuildings
        .filter(building => building.unlocked && building.size.currentValue > 0)
        .map(building => building.outputResource)
        .filter(resource => !cantTrade(resource)))];
}

/** See judgeTrade() in diplomacy.js. `offer.proposer` is the player's settlement. */
function npcRefuses(settlement, offer) {
    const { worth, cost, deliverable } = judgeTrade(settlement, offer);
    return (deliverable.currentValue < offer.requestAmount
            && `${settlement.name} can't give ${offer.requestAmount} ${offer.requestResource.name} a year, only ${roundNumber(deliverable.currentValue)}`)
        || (worth.currentValue < cost.currentValue
            && `${settlement.name} won't accept: what you offer is worth ${roundNumber(worth.currentValue, 2)} to it, and what you ask for ${roundNumber(cost.currentValue, 2)}`);
}

export const MAX_TRADE_AGREEMENTS = 2;
export const MAX_TRADE_AMOUNT = 100;
/** { settlement, unit, amount = 1 }: what disarming gives back, and what of it doesn't fit in the storage, or null */
export function describeDisarm(game, { settlement, unit, amount = 1 }) {
    const described = settlement.army.describeDisarm(unit, amount);
    return described && described.text;
}

/** The trade screen warns when what you give is worth this many times what you get, at your own middle prices (question 65) */
export const TRADE_WARNING_RATIO = 1.5;

const getPlayerSettlement = game => game.settlements.find(settlement => settlement.leader.isPlayer);

/**
 * { offerResource, offerAmount, requestResource, requestAmount }: a warning if you give much more than you get, valued at the
 * middle prices of your own market (judgeForProposer() in diplomacy.js), or null. Not a refusal: you may still propose it.
 */
export function getTradeWarning(game, { offerResource, offerAmount, requestResource, requestAmount }) {
    const proposer = getPlayerSettlement(game);
    if (!proposer || !offerResource || !requestResource || !(offerAmount > 0) || !(requestAmount > 0)) return null;
    const { worth, cost } = judgeForProposer({ proposer, offerResource, offerAmount, requestResource, requestAmount });
    const ratio = cost.currentValue / worth.currentValue;
    return ratio >= TRADE_WARNING_RATIO
        ? `You give ${roundNumber(ratio, 1)} times as much as you get: what you give is worth ${roundNumber(cost.currentValue, 2)} at the middle prices of your market, and what you get ${roundNumber(worth.currentValue, 2)}`
        : null;
}
const getActiveAgreements = game => game.tradeAgreements.filter(agreement => agreement.active);

// ─── Clock and messages ───────────────────────────────────────────────────────

const play = action({
    refuse: game => clockStopped(game) || (game.gameClock.isRunning() && 'The game is already running'),
    apply: game => game.gameClock.startTimer(),
});
const pause = action({
    refuse: game => clockStopped(game) || (!game.gameClock.isRunning() && 'The game is already paused'),
    apply: game => game.gameClock.stopTimer(),
});
const nextDay = action({
    refuse: game => clockStopped(game) || (game.gameClock.isRunning() && 'Pause the game first'),
    apply: game => game.gameClock.forceTick(),
});
/** { replaceGame }: makes the same start again (see Game.startAgain()), and gives it to replaceGame(newGame) */
const startOver = action({
    refuse: game => afterDayOne(game),
    apply: (game, { replaceGame }) => replaceGame(game.startAgain()),
});
/** Closes the oldest message (game.gameMessages[0]) */
const readMessage = action({
    evenDuringBattle: true,
    refuse: game => game.gameMessages.length === 0 && 'There are no messages',
    apply: game => game.messageRead(),
});

// ─── Buildings and workers: { settlement, building } ──────────────────────────

const build = action({
    refuse: (game, { settlement, building }) => notYours(settlement) || notUnlocked(building)
        || (building.size.max && building.size.currentValue === building.size.max.currentValue && `${building.displayName} can't get any larger`)
        || (!building.canBuild(settlement.resourceStorages) && tooExpensive(settlement, building.buildInputs)),
    apply: (game, { settlement, building }) => settlement.addToBuildingSize(building, 1),
});
const demolish = action({
    refuse: (game, { settlement, building }) => notYours(settlement)
        || (building.size.currentValue <= 0 && 'There is nothing to demolish'),
    apply: (game, { settlement, building }) => settlement.addToBuildingSize(building, -1),
});
const upgrade = action({
    refuse: (game, { settlement, building }) => {
        const next = building.upgrades[building.currentUpgradeIndex];
        return notYours(settlement) || notUnlocked(building)
            || (!next && 'There is no further upgrade')
            || (!next.unlocked && `${next.name} is not unlocked yet`)
            || (!building.canUpgrade(settlement.resourceStorages)
                && tooExpensive(settlement, next.newBuildCost.map(([resource, amount]) => [resource, amount * building.size.currentValue])));
    },
    apply: (game, { settlement, building }) => changeUpgrade(game, settlement, building, 1),
});
const downgrade = action({
    refuse: (game, { settlement, building }) => notYours(settlement)
        || (!building.canDowngrade(settlement.resourceStorages) && 'It has not been upgraded'),
    apply: (game, { settlement, building }) => changeUpgrade(game, settlement, building, -1),
});
/** Upgrades (1) or downgrades (-1), and says in the message log how much of the old goods that destroyed */
function changeUpgrade(game, settlement, building, direction) {
    const destroyed = building.getStockDestroyed(settlement.resourceStorages, direction);
    const before = destroyed && destroyed.storage.amount.baseValue;
    const oldName = building.displayName;
    settlement.upgradeBuilding(building, direction);
    const lost = destroyed ? before - destroyed.storage.amount.baseValue : 0;
    if (lost > 0) {
        game.logMessage(`${direction > 0 ? 'Upgrading' : 'Downgrading'} the ${oldName} of ${settlement.name} destroyed ${roundNumber(lost, 1)} ${destroyed.storage.resource.name}.`);
    }
}
/** { settlement, building, amount = 1 }. If there are fewer jobs or unemployed people than `amount`, it adds as many as it can. */
const addWorkers = action({
    refuse: (game, { settlement, building, amount = 1 }) => notYours(settlement) || notUnlocked(building) || badAmount(amount)
        || (!building.totalJobs && 'Nobody can work here')
        || (building.emptyJobs.currentValue <= 0 && 'There are no empty jobs')
        || (settlement.unemployed.currentValue <= 0 && 'Nobody is unemployed'),
    apply: (game, { settlement, building, amount = 1 }) => settlement.addWorkersToBuilding(building, amount),
});
/** { settlement, building, amount = 1 }. If fewer than `amount` work there, it removes all of them. */
const removeWorkers = action({
    refuse: (game, { settlement, building, amount = 1 }) => notYours(settlement) || badAmount(amount)
        || (!(building.filledJobs?.currentValue > 0) && 'Nobody works here'),
    apply: (game, { settlement, building, amount = 1 }) => settlement.addWorkersToBuilding(building, -amount),
});
/** { settlement, on }. Gives unemployed people a job, now and from now on. */
const setAutoAssign = action({
    refuse: (game, { settlement }) => notYours(settlement),
    apply: (game, { settlement, on }) => {
        settlement.autoManageUnemployed = on;
        if (on) settlement.adjustJobs();
    },
});

// ─── Rations and trade ────────────────────────────────────────────────────────

/** { settlement, resource, change }: the ration is a part of the ideal amount, from 0 to 1. `change` is added to it. */
const changeRation = action({
    refuse: (game, { settlement, resource, change }) => {
        const ration = settlement.rationsDemanded[settlement.rationResources.indexOf(resource)];
        return notYours(settlement)
            || (!ration && `There are no rations of ${resource.name}`)
            || (!canMake(settlement, resource) && `You can't make ${resource.name} yet`)
            || (!(Number.isFinite(change) && change !== 0) && 'The change has to be a number other than 0')
            || (change > 0 && ration.currentValue >= 1 && 'Everyone already gets a full ration')
            || (change < 0 && ration.currentValue <= 0 && 'The ration is already 0');
    },
    apply: (game, { settlement, resource, change }) =>
        settlement.addToDesiredRation(settlement.rationsDemanded[settlement.rationResources.indexOf(resource)], change),
});

/**
 * { settlement, resource, amount }: the amount is per inhabitant per day, and is added to what is already bought or sold.
 * Buying more first reduces what you sell, and what is left of the amount is bought; the other way round too. While bankrupt,
 * buying stops at 0.
 */
const marketAction = direction => action({
    refuse: (game, { settlement, resource, amount }) => {
        const roads = settlement.getBuildingByName(Roads.name);
        const marketResource = settlement.market.find(resource);
        return notYours(settlement)
            || (roads.size.currentValue === 0 && 'You need roads to trade')
            || (!marketResource && `${resource.name} can't be traded`)
            || (!getMarketGoods(settlement).includes(marketResource) && `You can't make ${resource.name} yet, and have none`)
            || (!(Number.isFinite(amount) && amount > 0) && 'The amount has to be a number above 0')
            // What you can't make can only be sold. Buying it is a design question that is still open (knowledge.md)
            || (direction > 0 && !canMake(settlement, resource) && settlement.market.getTradeVariable(marketResource, direction).sign === 1
                && `You can't make ${resource.name}, so you can only sell it`)
            // Buying more is refused, but buying less (Buy while you sell) or selling is still allowed
            || (settlement.bankrupt.currentValue === 1 && direction > 0 && settlement.market.getTradeVariable(marketResource, direction).sign === 1
                && 'You can\'t buy while you are bankrupt')
            || (settlement.market.isAtLimit(marketResource, direction)
                && `You can't ${direction > 0 ? 'buy' : 'sell'} more than ${roundNumber(settlement.market.marketAmountFactor.currentValue)} ${resource.name} per person per day`);
    },
    // Crosses over from selling to buying, and the other way round, but not into buying while bankrupt or what you can't make
    apply: (game, { settlement, resource, amount }) => settlement.market.changeTrade(settlement.market.find(resource), direction, amount,
        !(direction > 0 && (settlement.bankrupt.currentValue === 1 || !canMake(settlement, resource)))),
});
const buy = marketAction(1);
const sell = marketAction(-1);

/** { settlement (of the NPC), offerResource, offerAmount, requestResource, requestAmount }: amounts are per year */
const proposeTrade = action({
    refuse: (game, { settlement, offerResource, offerAmount, requestResource, requestAmount }) => {
        const own = getPlayerSettlement(game);
        const badTradeAmount = amount => badAmount(amount)
            || (amount > MAX_TRADE_AMOUNT && `You can't trade more than ${MAX_TRADE_AMOUNT} per year`);
        return (!own && 'You have no settlement')
            || (settlement.leader.isPlayer && `${settlement.name} is already yours`)
            || (getActiveAgreements(game).length >= MAX_TRADE_AGREEMENTS && `You can't have more than ${MAX_TRADE_AGREEMENTS} trade agreements`)
            || ((!offerResource || !requestResource) && 'Choose what to offer and what to ask for')
            || cantTrade(offerResource) || cantTrade(requestResource)
            || (!getTradeGoods(own).includes(offerResource) && `You don't make ${offerResource.name}`)
            || (!getTradeGoods(settlement).includes(requestResource) && `${settlement.name} doesn't make ${requestResource.name}`)
            || badTradeAmount(offerAmount) || badTradeAmount(requestAmount)
            || (offerResource === requestResource && 'Ask for something else than you offer')
            || npcRefuses(settlement, { proposer: own, offerResource, offerAmount, requestResource, requestAmount });
    },
    apply: (game, { settlement, offerResource, offerAmount, requestResource, requestAmount }) => {
        game.tradeAgreements.push(new TradeAgreement({
            fromSettlement: getPlayerSettlement(game),
            toSettlement: settlement,
            fromResource: offerResource,
            fromAmount: offerAmount,
            toResource: requestResource,
            toAmount: requestAmount,
            gameClock: game.gameClock,
            // Judged again before each delivery, as when it was proposed (question 42)
            judge: agreement => npcRefuses(agreement.toSettlement, { proposer: agreement.fromSettlement, offerResource: agreement.fromResource,
                offerAmount: agreement.fromAmount, requestResource: agreement.toResource, requestAmount: agreement.toAmount }),
            onShortfall: (agreement, { expected, daysLeft }) => {
                const { fromAmount, fromResource, toSettlement } = agreement;
                game.addGameMessage(`Trade agreement: in ${daysLeft} day${daysLeft === 1 ? '' : 's'} you have to deliver ${fromAmount} ${fromResource.name} to ${toSettlement.name},`
                    + ` but you will have only about ${roundNumber(Math.max(0, expected), 1)} (your stock and what it gains each day). If you can't deliver, the agreement is cancelled.`);
            },
            onCancel: (agreement, reason) => {
                game.addGameMessage(`Trade agreement cancelled: ${reason}.`);
                game.tradeAgreements = game.tradeAgreements.filter(other => other !== agreement);
            },
            // On the first day of the year, like the harvest's message, so it doesn't stop the clock on another day
            onExchange: (agreement, { fromDidNotFit }) => {
                const { fromSettlement, toSettlement, fromAmount, fromResource, toAmount, toResource } = agreement;
                const overflow = fromDidNotFit > 0 ? ` ${roundNumber(fromDidNotFit, 2)} ${toResource.name} did not fit in the storage, and is sold as overflow as far as the trade limit allows.` : '';
                game.addGameMessage(`Trade agreement: ${fromSettlement.name} delivered ${fromAmount} ${fromResource.name} to ${toSettlement.name}, and got ${toAmount} ${toResource.name}.${overflow}`
                    + ` Next delivery: ${game.gameClock.timeTranslator(agreement.getNextExchangeDay()).text}.`);
            },
        }));
    },
});
/** { agreement } */
const cancelTrade = action({
    refuse: (game, { agreement }) => !getActiveAgreements(game).includes(agreement) && 'This agreement has already ended',
    apply: (game, { agreement }) => agreement.cancel('you ended it'),
});

// ─── Army: { settlement, unit, amount = 1 }, where unit is a resource such as Resources.ironSpears ─────────

const notAUnit = unit => !MilitaryUnits.weaponCosts[unit.name] && `${unit.name} are not soldiers`;

const arm = action({
    refuse: (game, { settlement, unit, amount = 1 }) => {
        const refusal = notYours(settlement) || notAUnit(unit) || badAmount(amount);
        if (refusal) return refusal;
        const cost = MilitaryUnits.weaponCosts[unit.name];
        return tooExpensive(settlement, [[Resources[cost.resourceName], cost.amount * amount]])
            || (settlement.soldiers.currentValue + amount > settlement.populationSizeExternal.currentValue && 'There can\'t be more soldiers than people');
    },
    apply: (game, { settlement, unit, amount = 1 }) => settlement.armSoldiers(unit, amount),
});
const disarm = action({
    refuse: (game, { settlement, unit, amount = 1 }) => notYours(settlement) || notAUnit(unit) || badAmount(amount)
        || (getStorage(settlement, unit).amount.baseValue < amount && `You don't have ${amount} ${unit.name}`),
    apply: (game, { settlement, unit, amount = 1 }) => settlement.disarmSoldiers(unit, amount),
});

// ─── Research: { research }, from the researchTree of your faction ────────────

const research = action({
    refuse: (game, { research }) => {
        const { faction } = game.playerCharacter;
        const category = Object.values(faction.researchTree).find(list => list.includes(research));
        if (!category) return 'This is not in the research tree of your faction';
        if (faction.canResearch(research)) return null;
        if (research.researched) return `${research.name} is already researched`;
        const previous = category[category.indexOf(research) - 1];
        if (previous && !previous.researched) return `You have to research ${previous.name} first`;
        return `You need ${roundNumber(research.researchCost - faction.getTotalResearch())} more research`;
    },
    apply: (game, { research }) => game.playerCharacter.faction.activateResearch(research),
});

// ─── Character and faction ────────────────────────────────────────────────────

const getTraitGroup = (character, trait) =>
    Object.values(character.traitGroups).find(({ choices }) => choices.some(choice => trait instanceof choice));

const hasTrait = (character, TraitClass) => character.traits.some(trait => trait.constructor === TraitClass);

function replaceTrait(character, trait) {
    const { trait: oldTrait } = getTraitGroup(character, trait);
    if (oldTrait) character.removeTrait(oldTrait);
    character.addTrait(trait);
}

/** { character, trait }: a new trait from the `choices` of one of the character's traitGroups. It replaces the old one. */
const chooseTrait = action({
    refuse: (game, { character, trait }) => notYou(character) || afterDayOne(game)
        || (!getTraitGroup(character, trait) && `${trait.name} is not a trait that you can choose`)
        || (hasTrait(character, trait.constructor) && `You already have ${trait.name}`),
    apply: (game, { character, trait }) => replaceTrait(character, trait),
});
/** { character, preset }: one of LEADER_PRESETS, replaces all five traits */
const choosePreset = action({
    refuse: (game, { character, preset }) => notYou(character) || afterDayOne(game)
        || (preset.traits.every(TraitClass => hasTrait(character, TraitClass)) && `You already have all traits of ${preset.name}`),
    apply: (game, { character, preset }) => preset.traits.forEach(TraitClass => replaceTrait(character, new TraitClass())),
});
/** { character, culture }: a new culture, e.g. new Cultures.Roman() */
const chooseCulture = action({
    refuse: (game, { character }) => notYou(character) || afterDayOne(game),
    apply: (game, { character, culture }) => character.changeCulture(culture),
});
/** { character, religion }: a new religion, see getAllowedReligions() */
const chooseReligion = action({
    refuse: (game, { character, religion }) => notYou(character) || afterDayOne(game)
        || (!getAllowedReligions(character.culture).some(Religion => religion instanceof Religion)
            && `${religion.name} doesn't go with ${character.culture.name} culture`),
    apply: (game, { character, religion }) => character.changeReligion(religion),
});
/** { faction, privilege, change }: one of faction.privileges, and 1 or -1. Works at once, but the clock stops until confirmPrivileges. */
const changePrivilege = action({
    refuse: (game, { faction, privilege, change }) => notYourFaction(faction)
        || (Math.abs(change) !== 1 && 'Privileges change one step at a time')
        || (change === 1 && privilege.num >= privilege.traits.length && `There are no more ${privilege.name}`)
        || (change === 1 && faction.getNumPrivileges() >= faction.numPrivilegesAllowed && `You can't give more than ${faction.numPrivilegesAllowed} privileges`)
        || (change === -1 && privilege.num <= 0 && `There are no ${privilege.name} to take away`),
    apply: (game, { faction, privilege, change }) => faction.changePrivilegeTentatively(faction.privileges.indexOf(privilege), change),
});
/** { faction } */
const confirmPrivileges = action({
    refuse: (game, { faction }) => notYourFaction(faction) || (!faction.tentativelyChanged && 'The privileges have not changed'),
    apply: (game, { faction }) => faction.confirmPrivilegeChanges(),
});

// ─── Names ────────────────────────────────────────────────────────────────────

/** A name that the player chose no longer follows the culture */
function rename(target, name) {
    target.name = name.trim();
    target._nameIsDefault = false;
}
/** { settlement, name } */
const renameSettlement = action({
    refuse: (game, { settlement, name }) => notYours(settlement) || noName(name),
    apply: (game, { settlement, name }) => rename(settlement, name),
});
/** { character, name } */
const renameCharacter = action({
    refuse: (game, { character, name }) => notYou(character) || noName(name),
    apply: (game, { character, name }) => rename(character, name),
});
/** { faction, name } */
const renameFaction = action({
    refuse: (game, { faction, name }) => notYourFaction(faction) || noName(name),
    apply: (game, { faction, name }) => { faction.name = name.trim(); },
});

// ─── Events and battles ───────────────────────────────────────────────────────
// Everything that depends on how the events folder works is in this section.

function getBattle(event) {
    return event.occurrence.battle;
}
const BATTLE_MOVES = {
    skirmish: ['skirmish', 'move_in', 'flee'],
    clash: ['clash', 'manoeuvre', 'flee'],
};
/** Every move of a battle, in any phase */
export const ALL_BATTLE_MOVES = [...new Set(Object.values(BATTLE_MOVES).flat())];
/** Which moves are possible now in the battle of this event */
export function getBattleMoves(event) {
    const battle = getBattle(event);
    return battle && !battle.ended ? BATTLE_MOVES[battle.phase] : [];
}
/** What the player can still choose for this event. Makes new choices every time, so compare them by name. */
export function getEventChoices(event) {
    return event.isActive() ? event.getEventChoices() : [];
}

/** { event, choice }: the name of one of getEventChoices() */
const chooseForEvent = action({
    refuse: (game, { event, choice }) => {
        const choices = getEventChoices(event);
        const found = choices.find(({ name }) => name === choice);
        return (choices.length === 0 && `There is nothing to choose for ${event.name}`)
            || (!found && `Choose one of: ${choices.map(({ name }) => name).join(', ')}`)
            || found.whyNot(); // E.g. a tribute without the gold (question 58), or a fight without soldiers (59)
    },
    apply: (game, { event, choice }) => event.applyChoice(getEventChoices(event).find(({ name }) => name === choice)),
});
/** { event, move }: one of getBattleMoves() */
const battleMove = action({
    evenDuringBattle: true,
    refuse: (game, { event, move }) => {
        const moves = getBattleMoves(event);
        const phase = Object.keys(BATTLE_MOVES).find(phase => BATTLE_MOVES[phase].includes(move));
        return (moves.length === 0 && 'There is no battle going on')
            || (!moves.includes(move) && (phase ? `Only in the ${phase} phase. Now: ${moves.join(', ')}` : `Choose one of: ${moves.join(', ')}`));
    },
    apply: (game, { event, move }) => event.advanceBattle(move),
});
/** { event }: the player has seen what happened. In the UI that is opening its pop-up, which happens by itself. */
const readEvent = action({
    evenDuringBattle: true,
    refuse: (game, { event }) => (!event.isActive() && `${event.name} is not going on`) || (event.read && `${event.name} has already been read`),
    apply: (game, { event }) => { event.read = true; },
});
/** { event }: the clock stays stopped until this is done */
const closeBattleReport = action({
    evenDuringBattle: true,
    refuse: (game, { event }) => !getBattle(event)?.ended && 'There is no battle report',
    apply: (game, { event }) => event.closeBattleReport(),
});

export const playerActions = {
    play, pause, nextDay, startOver, readMessage,
    build, demolish, upgrade, downgrade, addWorkers, removeWorkers, setAutoAssign,
    changeRation, buy, sell, proposeTrade, cancelTrade,
    arm, disarm,
    research,
    chooseTrait, choosePreset, chooseCulture, chooseReligion, changePrivilege, confirmPrivileges,
    renameSettlement, renameCharacter, renameFaction,
    readEvent, chooseForEvent, battleMove, closeBattleReport,
};
