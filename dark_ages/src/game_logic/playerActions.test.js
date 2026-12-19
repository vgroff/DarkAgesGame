/**
 * playerActions.test.js
 *
 * For every player action: it does its job when it is allowed, and otherwise gives a reason and changes nothing.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { Cultures, LEADER_PRESETS, getAllowedReligions } from './character';
import { judgeTrade, TradeAgreement } from './diplomacy';
import { Variable } from './UIUtils';
import { BanditRaid, NomadsArrive } from './events';
import Game from './game';
import GameUI from './gameUI';
import { MAX_TRADE_AMOUNT, canMake, describeDisarm, getBattleMoves, getEventChoices, getMarketGoods, getTradeGoods, getTradeWarning, playerActions } from './playerActions';
import { Farm, Housing, LumberjacksHut, Roads, Storage, WeaponMaker } from './settlement/building';
import { Resources } from './settlement/resource';
import { ThemeContext, getTheme } from './theme';
import { Timer } from './timer';
import { roundNumber } from './utils';

// jsdom doesn't have these, and variable.js uses them
global.URL.createObjectURL = () => 'blob:mock';
global.URL.revokeObjectURL = () => {};

const SCENARIO = {
    id: 'playerActionsTest',
    startingPopulation: 40,
    skipTraitSelection: true,
    eventBanUntilDay: 1e9,
    playerTerrain: 'NoTerrain',
    startingResources: {
        [Resources.wood.name]: 300,
        [Resources.food.name]: 400,
        [Resources.labourTime.name]: 300,
        [Resources.ironWeaponry.name]: 3,
    },
    startingBuildingSizes: {
        [Farm.name]: 4, [Housing.name]: 4, [LumberjacksHut.name]: 2, [Storage.name]: 3, [Roads.name]: 1, [WeaponMaker.name]: 1,
    },
    startingBuildingUpgrades: { [WeaponMaker.name]: 0 }, // Iron
};

let game;
let player;
let npc;
let character;
let faction;
const tested = new Set();
beforeEach(() => {
    jest.useFakeTimers();
    ['log', 'warn', 'error'].forEach(level => jest.spyOn(console, level).mockImplementation(() => {}));
    startGame();
});
afterEach(() => {
    game.gameClock.stopTimer();
    jest.useRealTimers();
    jest.restoreAllMocks();
});
function startGame(scenario = {}) {
    game = new Game({ ...SCENARIO, ...scenario });
    game.gameMessages = [];
    [player, npc] = game.settlements;
    character = game.playerCharacter;
    faction = character.faction;
}

const getBuilding = ({ name }) => player.getBuildingByName(name);
const getAmount = (settlement, resource) => settlement.resourceStorages.find(storage => storage.resource === resource).amount;
const setAmount = (resource, amount) => getAmount(player, resource).setNewBaseValue(amount, 'test');

function expectAllowed(name, args) {
    tested.add(name);
    expect(playerActions[name].can(game, args)).toEqual({ allowed: true, reason: null });
    expect(playerActions[name].do(game, args)).toEqual({ allowed: true, reason: null });
}
/** `getState`: what should stay the same */
function expectRefused(name, args, reason, getState = () => null) {
    tested.add(name);
    const before = getState();
    const answer = playerActions[name].can(game, args);
    expect(answer).toEqual({ allowed: false, reason: expect.stringMatching(reason) });
    expect(playerActions[name].do(game, args)).toEqual(answer);
    expect(getState()).toEqual(before);
}

describe('clock', () => {
    test('play, pause and next day', () => {
        const { gameClock } = game;
        const day = gameClock.currentValue;
        expectRefused('pause', undefined, /already paused/);
        expectAllowed('nextDay');
        expect(gameClock.currentValue).toBe(day + 1);
        expectAllowed('play');
        expect(gameClock.isRunning()).toBe(true);
        expectRefused('play', undefined, /already running/);
        expectRefused('nextDay', undefined, /Pause/, () => gameClock.currentValue);
        expectAllowed('pause');
        expect(gameClock.isRunning()).toBe(false);
    });

    test('nothing works while the clock is stopped, and the reason says why', () => {
        game.gameClock.forceStopTimer('some event');
        for (const name of ['play', 'pause', 'nextDay']) {
            expectRefused(name, undefined, /^The clock is stopped: some event$/, () => game.gameClock.currentValue);
        }
    });

    test('start day 1 again: the same start, with the traits to choose again, and only before the first day has passed', () => {
        startGame({ skipTraitSelection: false, playerTerrain: 'Marshlands' });
        const summary = ({ settlements, playerCharacter, npcCharacter, gameClock }) => ({
            names: [...settlements.map(({ name }) => name), playerCharacter.name, npcCharacter.name, npcCharacter.culture.name],
            npcTraits: npcCharacter.traits.map(({ name }) => name),
            playerTraits: playerCharacter.traits.length,
            stocks: settlements.map(({ resourceStorages }) => resourceStorages.map(({ amount }) => amount.baseValue)),
            day: gameClock.currentValue,
            harvest: game.harvestEvent.occurrence.harvestSuccess,
        });
        const atStart = summary(game);
        expectAllowed('choosePreset', { character, preset: LEADER_PRESETS[0] });
        expectAllowed('renameSettlement', { settlement: player, name: 'Camelot' });
        setAmount(Resources.wood, 3);
        const oldGame = game;
        const replaceGame = newGame => { game = newGame; };
        expectAllowed('startOver', { replaceGame });
        expect(game).not.toBe(oldGame);
        expect(summary(game)).toEqual(atStart);
        expect(oldGame.gameClock.subscriptions).toEqual([]); // The old game stops for good
        expectRefused('nextDay', undefined, /choose all character traits/);

        expectAllowed('choosePreset', { character: game.playerCharacter, preset: LEADER_PRESETS[0] });
        expectAllowed('nextDay');
        expectRefused('startOver', { replaceGame }, /before the first day/, () => game);
    });

    test('reading messages', () => {
        expectRefused('readMessage', undefined, /no messages/);
        game.gameMessages = ['first', 'second'];
        expectAllowed('readMessage');
        expect(game.gameMessages).toEqual(['second']);
    });
});

describe('buildings', () => {
    test('build', () => {
        const building = getBuilding(Farm);
        const args = { settlement: player, building };
        expectAllowed('build', args);
        expect(building.size.currentValue).toBe(5);
        setAmount(Resources.wood, 1);
        expectRefused('build', args, /^You need .* more wood/, () => building.size.currentValue);
        building.unlocked = false;
        expectRefused('build', args, /not unlocked/);
    });

    test('some buildings have a maximum size', () => {
        const building = player.getBuildings().find(({ size, unlocked }) => unlocked && size.max);
        building.forceNewSize(building.size.max.currentValue);
        expectRefused('build', { settlement: player, building }, /can't get any larger/);
    });

    test('demolish', () => {
        const building = getBuilding(WeaponMaker);
        const args = { settlement: player, building };
        expectAllowed('demolish', args);
        expect(building.size.currentValue).toBe(0);
        expectRefused('demolish', args, /nothing to demolish/, () => building.size.currentValue);
    });

    test('upgrade and downgrade', () => {
        const building = getBuilding(Housing);
        const args = { settlement: player, building };
        const getIndex = () => building.currentUpgradeIndex;
        expectRefused('downgrade', args, /not been upgraded/, getIndex);
        expectRefused('upgrade', args, /not unlocked/, getIndex);
        building.upgrades[0].unlocked = true;
        setAmount(Resources.wood, 0);
        expectRefused('upgrade', args, /^You need .* more/, getIndex);
        for (const [resource] of building.upgrades[0].newBuildCost) {
            getAmount(player, resource).max?.setNewBaseValue?.(1e6, 'test');
            setAmount(resource, 1e5);
        }
        building.forceNewSize(1);
        expectAllowed('upgrade', args);
        expect(getIndex()).toBe(1);
        expectAllowed('downgrade', args);
        expect(getIndex()).toBe(0);
        building.upgrades = [];
        expectRefused('upgrade', args, /no further upgrade/);
    });

    test('workers', () => {
        const building = getBuilding(Farm);
        const args = { settlement: player, building };
        const getJobs = () => building.filledJobs.currentValue;
        const filled = getJobs();
        expect(filled).toBeGreaterThan(3);
        expectAllowed('removeWorkers', { ...args, amount: 3 });
        expect(getJobs()).toBe(filled - 3);
        expectAllowed('addWorkers', args);
        expect(getJobs()).toBe(filled - 2);
        expectRefused('addWorkers', { ...args, amount: -1 }, /above 0/, getJobs);
        expectRefused('removeWorkers', { ...args, amount: 0.5 }, /whole number/, getJobs);
        expectAllowed('removeWorkers', { ...args, amount: 1000 });
        expect(getJobs()).toBe(0);
        expectRefused('removeWorkers', args, /Nobody works here/, getJobs);
        expectAllowed('addWorkers', { ...args, amount: 1000 });
        expect(building.emptyJobs.currentValue * player.unemployed.currentValue).toBe(0);
        expectRefused('addWorkers', { settlement: player, building: getBuilding(Storage) }, /Nobody can work here/);
    });

    test('adding workers needs both empty jobs and unemployed people', () => {
        const building = getBuilding(Farm);
        const args = { settlement: player, building };
        player.resourceBuildings.forEach(other => other.setNewFilledJobs(0));
        building.setNewFilledJobs(building.totalJobs.currentValue);
        expectRefused('addWorkers', args, /no empty jobs/);
        building.setNewFilledJobs(building.totalJobs.currentValue - 1);
        player.populationSizeInternal.setNewBaseValue(building.totalJobs.currentValue - 1, 'test');
        expect(player.unemployed.currentValue).toBe(0);
        expectRefused('addWorkers', args, /Nobody is unemployed/);
    });

    test('automatic job assignment', () => {
        player.addWorkersToBuilding(getBuilding(Farm), -3);
        expectAllowed('setAutoAssign', { settlement: player, on: true });
        expect([player.autoManageUnemployed, player.unemployed.currentValue]).toEqual([true, 0]);
        expectAllowed('setAutoAssign', { settlement: player, on: false });
        expect(player.autoManageUnemployed).toBe(false);
        expectRefused('setAutoAssign', { settlement: npc, on: true }, /not yours/, () => npc.autoManageUnemployed);
    });

    test('automatic job assignment also gives a job to those who lose theirs later', () => {
        expectAllowed('build', { settlement: player, building: getBuilding(LumberjacksHut) }); // Room for those who lose their job
        expectAllowed('setAutoAssign', { settlement: player, on: true });
        const farm = getBuilding(Farm);
        const jobsTaken = () => player.resourceBuildings.reduce((sum, b) => sum + b.filledJobs.currentValue, 0);
        const hadWork = jobsTaken();
        expect(farm.emptyJobs.currentValue).toBe(0);
        // Room elsewhere for those who lose their job on the farm
        const roomElsewhere = player.resourceBuildings.filter(b => b !== farm).reduce((sum, b) => sum + b.emptyJobs.currentValue, 0);
        expect(roomElsewhere).toBeGreaterThanOrEqual(farm.totalJobs.currentValue / farm.size.currentValue);
        expectAllowed('demolish', { settlement: player, building: farm });
        expect(player.unemployed.currentValue).toBe(0);
        expect(jobsTaken()).toBe(hadWork);

        // Without it, they stay unemployed
        expectAllowed('setAutoAssign', { settlement: player, on: false });
        expectAllowed('demolish', { settlement: player, building: farm });
        expect(player.unemployed.currentValue).toBeGreaterThan(0);
    });

    test('only in your own settlement', () => {
        const args = { settlement: npc, building: npc.getBuildingByName(Farm.name) };
        for (const name of ['build', 'demolish', 'upgrade', 'downgrade', 'addWorkers', 'removeWorkers']) {
            expectRefused(name, args, /not yours/, () => args.building.size.currentValue);
        }
    });
});

describe('rations and the market', () => {
    test('rations', () => {
        const args = { settlement: player, resource: Resources.food };
        const ration = player.rationsDemanded[player.rationResources.indexOf(Resources.food)];
        expect(ration.currentValue).toBe(1);
        expectRefused('changeRation', { ...args, change: 0.1 }, /full ration/, () => ration.currentValue);
        expectAllowed('changeRation', { ...args, change: -0.1 });
        expect(ration.currentValue).toBeCloseTo(0.9);
        expectAllowed('changeRation', { ...args, change: -5 });
        expect(ration.currentValue).toBe(0);
        expectRefused('changeRation', { ...args, change: -0.1 }, /already 0/);
        expectRefused('changeRation', { ...args, change: 0 }, /other than 0/);
        expectRefused('changeRation', { ...args, resource: Resources.iron, change: -0.1 }, /no rations of iron/);
        expectRefused('changeRation', { ...args, settlement: npc, change: -0.1 }, /not yours/);
    });

    test('steps of a ration add up exactly, so that a full ration is full', () => {
        const args = { settlement: player, resource: Resources.coal };
        const ration = player.rationsDemanded[player.rationResources.indexOf(Resources.coal)];
        expectAllowed('changeRation', { ...args, change: -1 });
        for (let i = 0; i < 10; i++) expectAllowed('changeRation', { ...args, change: 0.1 }); // 0.1 ten times is 0.9999999999999999
        expect(ration.currentValue).toBe(1);
        expectRefused('changeRation', { ...args, change: 0.1 }, /full ration/);
        for (let i = 0; i < 3; i++) expectAllowed('changeRation', { ...args, change: -0.05 });
        expect(ration.currentValue).toBe(0.85);
    });

    test('buying and selling', () => {
        const args = { settlement: player, resource: Resources.food };
        const { buyProp, desiredSellProp } = player.market.find(Resources.food);
        const getTrade = () => [buyProp.currentValue, desiredSellProp.currentValue];
        expectAllowed('buy', { ...args, amount: 0.1 });
        expect(getTrade()).toEqual([0.1, 0]);
        expectAllowed('sell', { ...args, amount: 0.2 }); // First stops buying, then sells the rest
        expect(getTrade()).toEqual([0, 0.1]);
        expectAllowed('buy', { ...args, amount: 0.25 }); // And back
        expect(getTrade()).toEqual([0.15, 0]);
        expectAllowed('sell', { ...args, amount: 0.15 }); // Exactly to 0
        expect(getTrade()).toEqual([0, 0]);
        expectAllowed('sell', { ...args, amount: 100 });
        expect(desiredSellProp.currentValue).toBe(player.market.marketAmountFactor.currentValue);
        expectRefused('sell', { ...args, amount: 0.1 }, /can't sell more than/, getTrade);
        expectAllowed('buy', { ...args, amount: 100 }); // Crosses over all the way to the most it can buy
        expect(buyProp.currentValue).toBe(player.market.marketAmountFactor.currentValue);
        expectRefused('buy', { ...args, amount: 0.1 }, /can't buy more than/, getTrade);
        expectRefused('buy', { ...args, amount: -1 }, /above 0/, getTrade);
        expectRefused('sell', { ...args, amount: NaN }, /above 0/, getTrade);
    });

    test('while bankrupt, buying is refused, but selling and buying less are not', () => {
        const args = { settlement: player, resource: Resources.food, amount: 0.1 };
        const { buyProp, desiredSellProp } = player.market.find(Resources.food);
        const getChoices = () => [buyProp.baseValue, desiredSellProp.baseValue];
        expectAllowed('buy', { ...args, amount: 0.2 });
        game.treasury.setNewBaseValue(-1, 'test');
        expectRefused('buy', args, /^You can't buy while you are bankrupt$/, getChoices);
        expectAllowed('sell', args); // Buys less, once the debts are paid
        expect(getChoices()).toEqual([0.1, 0]);
        expectAllowed('sell', args);
        expectAllowed('sell', args);
        expect(getChoices()).toEqual([0, 0.1]);
        expectAllowed('buy', { ...args, amount: 0.3 }); // Sells less, but stops at 0: it can't buy
        expect(getChoices()).toEqual([0, 0]);
        expectRefused('buy', args, /bankrupt/, getChoices);
    });

    test('what you have but can\'t make is listed, and can be sold but not bought (questions 66 and 67)', () => {
        const weapons = player.market.find(Resources.steelWeaponry);
        const args = { settlement: player, resource: Resources.steelWeaponry, amount: 0.1 };
        expect(canMake(player, Resources.steelWeaponry)).toBe(false);
        expect(getMarketGoods(player)).not.toContain(weapons);
        setAmount(Resources.steelWeaponry, 10);
        expect(getMarketGoods(player)).toContain(weapons);
        const getChoices = () => [weapons.buyProp.baseValue, weapons.desiredSellProp.baseValue];
        expectRefused('buy', args, /^You can't make steel weaponry, so you can only sell it$/, getChoices);
        expectAllowed('sell', args);
        expectAllowed('buy', { ...args, amount: 0.3 }); // Sells less, but doesn't cross over into buying
        expect(getChoices()).toEqual([0, 0]);
        // Still listed while it is sold, also once the stock is gone
        expectAllowed('sell', args);
        setAmount(Resources.steelWeaponry, 0);
        expect(getMarketGoods(player)).toContain(weapons);
    });

    test('what can not be traded', () => {
        const args = { settlement: player, amount: 0.1 };
        expectRefused('buy', { ...args, resource: Resources.labourTime }, /can't be traded/);
        getBuilding(Farm).unlocked = false;
        player.resourceBuildings.filter(building => building.outputResource === Resources.food).forEach(building => { building.unlocked = false; });
        setAmount(Resources.food, 0);
        expectRefused('buy', { ...args, resource: Resources.food }, /can't make food yet, and have none/);
        getBuilding(Roads).forceNewSize(0);
        expectRefused('sell', { ...args, resource: Resources.food }, /need roads/);
        expectRefused('sell', { ...args, settlement: npc, resource: Resources.food }, /not yours/);
    });
});

describe('trade agreements', () => {
    let offer;
    beforeEach(() => {
        // Food is worth more to the NPC than research, and it has plenty of research
        offer = { settlement: npc, offerResource: Resources.food, offerAmount: 5, requestResource: Resources.research, requestAmount: 3 };
    });
    const getAgreements = () => game.tradeAgreements.length;

    test('propose and cancel', () => {
        expectAllowed('proposeTrade', offer);
        const [agreement] = game.tradeAgreements;
        expect([agreement.fromSettlement === player, agreement.fromAmount, agreement.toAmount]).toEqual([true, 5, 3]);
        expectAllowed('cancelTrade', { agreement });
        expect([getAgreements(), game.gameMessages.length]).toEqual([0, 1]);
        expectRefused('cancelTrade', { agreement }, /already ended/);
    });

    test('a delivery is told with the day of the next one', () => {
        expectAllowed('proposeTrade', offer);
        const [agreement] = game.tradeAgreements;
        expect(agreement.getNextExchangeDay()).toBe(12);
        game.gameMessages = [];
        for (let day = 0; day < 12; day++) game.gameClock.forceTick();
        expect(agreement.getNextExchangeDay()).toBe(24);
        expect(game.gameMessages).toContain(`Trade agreement: ${player.name} delivered 5 food to ${npc.name}, and got 3 research. Next delivery: Day 1, Spring, Year 3.`);
    });

    test('no more than two at a time', () => {
        expectAllowed('proposeTrade', offer);
        expectAllowed('proposeTrade', offer);
        expectRefused('proposeTrade', offer, /more than 2/, getAgreements);
    });

    test('refused offers', () => {
        const refused = (changes, reason) => expectRefused('proposeTrade', { ...offer, ...changes }, reason, getAgreements);
        refused({ settlement: player }, /already yours/);
        refused({ offerResource: null }, /Choose what/);
        refused({ offerResource: Resources.steelTools }, /You don't make steel tools/);
        refused({ requestResource: Resources.steelTools }, /doesn't make steel tools/);
        refused({ offerResource: Resources.mudHuts }, /trade mud huts, as it can't be stored/);
        refused({ requestResource: Resources.mudHuts }, /trade mud huts, as it can't be stored/);
        refused({ offerResource: Resources.labourTime }, /trade labour time, as it can't be taken to another settlement/);
        refused({ requestResource: Resources.labourTime }, /trade labour time, as it can't be taken to another settlement/);
        refused({ offerAmount: -5 }, /above 0/);
        refused({ requestAmount: 1.5 }, /whole number/);
        refused({ requestAmount: MAX_TRADE_AMOUNT + 1 }, /more than 100/);
        refused({ requestResource: Resources.food }, /something else than you offer/);
    });

    test('the NPC refuses what is worth less to it than what it gives, with the numbers it used', () => {
        const absurd = { ...offer, offerAmount: 1, requestAmount: 100 };
        const { worth, cost } = judgeTrade(npc, { ...absurd, proposer: player });
        expect(worth.currentValue).toBeLessThan(cost.currentValue);
        expectRefused('proposeTrade', absurd,
            `${npc.name} won't accept: what you offer is worth ${roundNumber(worth.currentValue, 2)} to it, and what you ask for ${roundNumber(cost.currentValue, 2)}`, getAgreements);
    });

    test('the NPC refuses what it can\'t give every year', () => {
        const research = npc.resourceStorages.find(storage => storage.resource === Resources.research);
        research.amount.setNewBaseValue(0, 'test');
        const greedy = { ...offer, offerAmount: 100, requestAmount: 100 };
        const { deliverable } = judgeTrade(npc, { ...greedy, proposer: player });
        expect(deliverable.currentValue).toBeLessThan(100);
        expectRefused('proposeTrade', greedy, `can't give 100 research a year, only ${roundNumber(deliverable.currentValue)}`, getAgreements);
    });

    test('only goods that can be stored and taken elsewhere are offered: not labour time, but research', () => {
        const houses = player.resourceBuildings.find(building => building.outputResource === Resources.mudHuts);
        expect(houses.unlocked && houses.size.currentValue > 0).toBe(true);
        [player, npc].forEach(settlement => expect(getTradeGoods(settlement).every(({ cumulates }) => cumulates)).toBe(true));
        [player, npc].forEach(settlement => expect(getTradeGoods(settlement)).toContain(Resources.research));
        [player, npc].forEach(settlement => expect(getTradeGoods(settlement)).not.toContain(Resources.labourTime));
    });

    test('the neighbour judges it again before each delivery, and cancels it with a message if it no longer wants it (question 42)', () => {
        expectAllowed('proposeTrade', offer);
        // It now uses all its research itself, so it can't give 3 a year any more
        npc.resourceStorages.find(storage => storage.resource === Resources.research).addDemand('test', new Variable({ name: 'test use', startingValue: 1e6 }));
        game.gameMessages = [];
        for (let day = 0; day < 12; day++) game.gameClock.forceTick();
        expect(getAgreements()).toBe(0);
        expect(game.gameMessages.join('\n')).toMatch(new RegExp(`Trade agreement cancelled: ${npc.name} judged it again before the delivery, and no longer wants it. ${npc.name} can't give 3 research a year, only 0`));
    });

    test(`a message ${TradeAgreement.WARNING_DAYS} days before a delivery that you won't be able to make (question 42)`, () => {
        expectAllowed('proposeTrade', offer);
        const food = player.resourceStorages.find(storage => storage.resource === Resources.food);
        food.addDemand('test', new Variable({ name: 'test use', startingValue: 1000 }));
        game.gameMessages = [];
        for (let day = 0; day < 12 - TradeAgreement.WARNING_DAYS - 1; day++) game.gameClock.forceTick();
        expect(game.gameMessages.join('\n')).not.toMatch(/you have to deliver/);
        game.gameClock.forceTick();
        expect(game.gameMessages).toContain(`Trade agreement: in ${TradeAgreement.WARNING_DAYS} days you have to deliver 5 food to ${npc.name}, but you will have only about 0 (your stock and what it gains each day). If you can't deliver, the agreement is cancelled.`);
    });

    test('a warning, not a refusal, when you give much more than you get (question 65)', () => {
        expect(getTradeWarning(game, { ...offer, offerAmount: 100, requestAmount: 1 })).toMatch(/^You give [\d.]+ times as much as you get: what you give is worth [\d.]+ at the middle prices of your market, and what you get [\d.]+$/);
        expect(getTradeWarning(game, { ...offer, offerAmount: 1, requestAmount: 100 })).toBeNull();
        expectAllowed('proposeTrade', { ...offer, offerAmount: 100, requestAmount: 1 });
    });

    test('goods that two buildings make are offered once', () => {
        const goods = getTradeGoods(player).map(({ name }) => name);
        expect(goods).toContain('food');
        expect(new Set(goods).size).toBe(goods.length);
    });
});

describe('army', () => {
    const args = () => ({ settlement: player, unit: Resources.ironSpears });
    const getSoldiers = () => player.soldiers.currentValue;

    test('arm and disarm', () => {
        expectAllowed('arm', { ...args(), amount: 2 });
        expect(getSoldiers()).toBe(2);
        expectRefused('arm', { ...args(), amount: 2 }, /^You need 1 more iron weaponry$/, getSoldiers);
        expectAllowed('disarm', args());
        expect(getSoldiers()).toBe(1);
        expectRefused('disarm', { ...args(), amount: 2 }, /don't have 2/, getSoldiers);
        expectRefused('disarm', { ...args(), amount: -2 }, /above 0/, getSoldiers);
    });

    test('arming may use the weapons made today, as building does (open question 37)', () => {
        const storage = player.resourceStorages.find(({ resource }) => resource === Resources.ironWeaponry);
        setAmount(Resources.ironWeaponry, 1);
        storage.addSupply(new Variable({ name: 'made today', startingValue: 2 })); // As if the weapon maker made them
        expect(storage.amount.currentValue).toBeCloseTo(3);
        expectAllowed('arm', { ...args(), amount: 3 });
        expect(getSoldiers()).toBe(3);
        expect(storage.amount.currentValue).toBeCloseTo(0);
        expectRefused('arm', args(), /^You need 1 more iron weaponry$/, getSoldiers);
        expectAllowed('nextDay');
        expect(storage.amount.baseValue).toBeCloseTo(0);
        expect(storage.owedToday.currentValue).toBe(0);
    });

    test('disarming into a full storage says what is sold and lost', () => {
        expectAllowed('arm', { ...args(), amount: 2 });
        const storage = player.resourceStorages.find(({ resource }) => resource === Resources.ironWeaponry);
        setAmount(Resources.ironWeaponry, storage.totalStorage.currentValue);
        // Said before (play test round 4)
        expect(describeDisarm(game, { ...args(), amount: 2 })).toBe('2 iron weaponry back, of which 2 don\'t fit in the storage: sold as overflow as far as the trade limit allows, or lost');
        setAmount(Resources.ironWeaponry, storage.totalStorage.currentValue - 1.5);
        expect(describeDisarm(game, { ...args(), amount: 2 })).toBe('2 iron weaponry back, of which 0.5 don\'t fit in the storage: sold as overflow as far as the trade limit allows, or lost');
        expect(describeDisarm(game, args())).toBe('1 iron weaponry back');
        setAmount(Resources.ironWeaponry, storage.totalStorage.currentValue);
        const logged = game.messageLog.length;
        expectAllowed('disarm', args());
        const [message] = game.messageLog.slice(logged).map(({ text }) => text);
        expect(message).toMatch(/^1 iron weaponry handed in did not fit in the storage of .*\. At the end of the day it is sold as overflow, as far as the trade limit allows: [\d.]+ for [\d.]+ gold/);
        const { overflowSold, overflowLost } = player.market.marketResources.find(({ resource }) => resource === Resources.ironWeaponry);
        expect(overflowSold.currentValue + overflowLost.currentValue).toBeCloseTo(1);
    });

    test('refused', () => {
        expectRefused('arm', { ...args(), unit: Resources.wood }, /not soldiers/);
        expectRefused('disarm', { ...args(), unit: Resources.wood }, /not soldiers/);
        expectRefused('arm', { ...args(), settlement: npc }, /not yours/);
        player.populationSizeInternal.setNewBaseValue(1, 'test');
        expectRefused('arm', { ...args(), amount: 3 }, /more soldiers than people/, getSoldiers);
    });
});

test('research', () => {
    const [first, second] = faction.researchTree.agriculture;
    getAmount(player, Resources.research).setNewBaseValue(50, 'test');
    expectRefused('research', { research: first }, /^You need .* more research$/, () => first.researched);
    getAmount(player, Resources.research).setNewBaseValue(1e4, 'test');
    expectRefused('research', { research: second }, /have to research Larger Plough first/, () => second.researched);
    expectAllowed('research', { research: first });
    expect(first.researched).toBe(true);
    expectRefused('research', { research: first }, /already researched/);
    expectRefused('research', { research: npc.leader.faction.researchTree.agriculture[0] }, /not in the research tree/);
});

describe('character and faction', () => {
    test('traits', () => {
        const { abilityTrait } = character.traitGroups;
        const [A, B] = abilityTrait.choices;
        expect(abilityTrait.trait).toBeInstanceOf(A); // The first one, as the scenario skips choosing
        expectAllowed('chooseTrait', { character, trait: new B() });
        expect(abilityTrait.trait).toBeInstanceOf(B);
        expect(character.traits.filter(trait => trait instanceof A)).toHaveLength(0);
        expectRefused('chooseTrait', { character, trait: faction.privileges[0].traits[0] }, /not a trait that you can choose/, () => character.traits.length);
        expectRefused('chooseTrait', { character: npc.leader, trait: new A() }, /not your character/);
        expectRefused('chooseTrait', { character, trait: new B() }, /already have/, () => character.traits);
    });

    test('every preset has one trait for each group', () => {
        for (const preset of LEADER_PRESETS) {
            expectAllowed('choosePreset', { character, preset });
            const traits = Object.values(character.traitGroups).map(({ trait }) => trait);
            expect(traits.map(trait => trait.constructor.name)).toEqual(preset.traits.map(({ name }) => name));
        }
        expectRefused('choosePreset', { character: npc.leader, preset: LEADER_PRESETS[0] }, /not your character/);
        // Found by the automatic checks: in a scenario that already gives these traits, the preset did nothing
        const last = LEADER_PRESETS[LEADER_PRESETS.length - 1];
        expectRefused('choosePreset', { character, preset: last }, new RegExp(`already have all traits of ${last.name}`), () => character.traits);
    });

    test('choosing all traits starts the clock', () => {
        startGame({ skipTraitSelection: false });
        expectRefused('nextDay', undefined, /choose all character traits/);
        expectAllowed('choosePreset', { character, preset: LEADER_PRESETS[0] });
        expectAllowed('nextDay');
    });

    test('culture and religion', () => {
        for (const Culture of Object.values(Cultures)) {
            expectAllowed('chooseCulture', { character, culture: new Culture() });
            expect(character.culture).toBeInstanceOf(Culture);
            for (const Religion of getAllowedReligions(character.culture)) {
                expectAllowed('chooseReligion', { character, religion: new Religion() });
                expect(character.religion).toBeInstanceOf(Religion);
            }
        }
        const { culture, religion } = character;
        expectRefused('chooseCulture', { character: npc.leader, culture }, /not your character/);
        expectRefused('chooseReligion', { character: npc.leader, religion }, /not your character/);
        expectRefused('chooseReligion', { character, religion: { name: 'football' } }, /football doesn't go with/, () => character.religion.name);
    });

    test('traits, culture and religion can only be changed before the first day has passed', () => {
        expectAllowed('nextDay');
        const [Trait] = character.traitGroups.abilityTrait.choices;
        const getChoices = () => [character.culture.name, character.religion.name, character.traits.map(({ name }) => name)];
        expectRefused('chooseTrait', { character, trait: new Trait() }, /^Only before the first day has passed$/, getChoices);
        expectRefused('choosePreset', { character, preset: LEADER_PRESETS[1] }, /before the first day/, getChoices);
        expectRefused('chooseCulture', { character, culture: new Cultures.Roman() }, /before the first day/, getChoices);
        expectRefused('chooseReligion', { character, religion: character.religion }, /before the first day/, getChoices);
    });

    test('privileges', () => {
        const [nobles, citizens] = faction.privileges;
        const getNums = () => faction.privileges.map(({ num }) => num);
        expectRefused('confirmPrivileges', { faction }, /not changed/);
        expectRefused('changePrivilege', { faction, privilege: citizens, change: 1 }, /more than 4 privileges/, getNums);
        expectRefused('changePrivilege', { faction, privilege: citizens, change: -1 }, /to take away/, getNums);
        expectAllowed('changePrivilege', { faction, privilege: nobles, change: -1 });
        expectAllowed('changePrivilege', { faction, privilege: citizens, change: 1 });
        expectRefused('changePrivilege', { faction, privilege: citizens, change: 1 }, /no more citizen privileges/, getNums);
        expectRefused('changePrivilege', { faction, privilege: nobles, change: -2 }, /one step/, getNums);
        expectRefused('nextDay', undefined, /confirm changes/);
        expectAllowed('confirmPrivileges', { faction });
        expect(getNums()).toEqual([3, 1, 0]);
        expectAllowed('nextDay');
        const others = npc.leader.faction;
        expectRefused('changePrivilege', { faction: others, privilege: others.privileges[0], change: -1 }, /not your faction/);
        expectRefused('confirmPrivileges', { faction: others }, /not your faction/);
    });

    test('names', () => {
        expectAllowed('renameSettlement', { settlement: player, name: ' Camelot ' });
        expectAllowed('renameCharacter', { character, name: 'Arthur' });
        expectAllowed('renameFaction', { faction, name: 'Britons' });
        const getNames = () => [player.name, character.name, faction.name];
        expect(getNames()).toEqual(['Camelot', 'Arthur', 'Britons']);
        expectRefused('renameSettlement', { settlement: player, name: ' ' }, /empty/, getNames);
        expectRefused('renameCharacter', { character, name: '' }, /empty/, getNames);
        expectRefused('renameFaction', { faction, name: '' }, /empty/, getNames);
        expectRefused('renameSettlement', { settlement: npc, name: 'Mine' }, /not yours/);
        expectRefused('renameCharacter', { character: npc.leader, name: 'Mordred' }, /not your character/);
        expectRefused('renameFaction', { faction: npc.leader.faction, name: 'Mine' }, /not your faction/);
        // Names that you chose stay when the culture changes
        expectAllowed('chooseCulture', { character, culture: new Cultures.Roman() });
        expect(getNames()).toEqual(['Camelot', 'Arthur', 'Britons']);
    });
});

describe('events', () => {
    const getEvent = EventClass => player.settlementEvents.find(event => event instanceof EventClass);

    test('every event can say what the choices are', () => {
        for (const event of player.settlementEvents) {
            expect(getEventChoices(event)).toEqual([]);
            event.fire();
            expect(Array.isArray(getEventChoices(event))).toBe(true);
        }
    });

    test('choose', () => {
        const event = getEvent(NomadsArrive);
        expectRefused('chooseForEvent', { event, choice: 'Send them away' }, /nothing to choose/);
        event.fire();
        expectRefused('chooseForEvent', { event, choice: 'Eat them' }, /^Choose one of: Take them in .*, Send them away/, () => event.appliedChoice);
        expectAllowed('chooseForEvent', { event, choice: 'Send them away' });
        expect(event.appliedChoice.name).toBe('Send them away');
        expectRefused('chooseForEvent', { event, choice: 'Send them away' }, /nothing to choose/);
    });

    test('a choice that is not possible now is refused with its reason: no gold for the tribute, no soldiers to fight', () => {
        const event = getEvent(BanditRaid);
        event.fire();
        const tribute = getEventChoices(event).find(({ name }) => name.startsWith('Pay tribute')).name;
        const gold = game.treasury.baseValue;
        expect(gold).toBeLessThan(event.tribute.currentValue);
        expectRefused('chooseForEvent', { event, choice: tribute }, `The tribute is ${event.tribute.currentValue} gold, and you have ${gold}`, () => event.appliedChoice);
        expectRefused('chooseForEvent', { event, choice: 'Fight them off' }, /^You have no soldiers$/, () => event.appliedChoice);
        game.treasury.setNewBaseValue(event.tribute.currentValue, 'test');
        expectAllowed('chooseForEvent', { event, choice: tribute });
        expect(game.treasury.baseValue).toBe(0);
    });

    test('read', () => {
        const event = getEvent(NomadsArrive);
        expectRefused('readEvent', { event }, /not going on/);
        event.fire();
        expectAllowed('readEvent', { event });
        expect(event.read).toBe(true);
        expectRefused('readEvent', { event }, /already been read/);
    });

    test('a battle has to be finished first', () => {
        const event = getEvent(BanditRaid);
        expectRefused('battleMove', { event, move: 'flee' }, /no battle/);
        expectRefused('closeBattleReport', { event }, /no battle report/);
        setAmount(Resources.ironWeaponry, 3);
        expectAllowed('arm', { settlement: player, unit: Resources.ironSpears, amount: 3 });
        event.fire();
        const fight = getEventChoices(event).find(({ name }) => /fight|defend|battle/i.test(name));
        expectAllowed('chooseForEvent', { event, choice: fight.name });
        expect(getBattleMoves(event)).toContain('flee');
        expectRefused('build', { settlement: player, building: getBuilding(Farm) }, /in a battle/);
        expectRefused('battleMove', { event, move: 'dance' }, /^Choose one of/);
        expectRefused('battleMove', { event, move: 'clash' }, /^Only in the clash phase. Now: skirmish, move_in, flee$/);
        expectRefused('closeBattleReport', { event }, /no battle report/);
        expectAllowed('battleMove', { event, move: 'flee' });
        expectRefused('battleMove', { event, move: 'flee' }, /no battle/);
        expectRefused('nextDay', undefined, /in a battle/);
        expectAllowed('closeBattleReport', { event });
        expectAllowed('nextDay');
    });
});

test('nothing can be done after the game is over, except reading the messages', () => {
    game.isGameOver = true;
    game.gameMessages = ['You lost'];
    expectRefused('nextDay', undefined, /game is over/);
    expectRefused('build', { settlement: player, building: getBuilding(Farm) }, /game is over/);
    expectAllowed('readMessage');
});

describe('the UI uses the same rules', () => {
    let uiTimer; // Each tick makes the screen up to date
    const renderGame = () => render(
        <ThemeContext.Provider value={getTheme('parchment')}>
            <GameUI game={game} internalTimer={uiTimer = new Timer({ name: 'test', every: 500 })} />
        </ThemeContext.Provider>
    );
    const button = name => screen.getAllByRole('button', { name, hidden: true })[0];

    test('clock buttons', () => {
        renderGame();
        const buttons = () => [/Play/, /Pause/, /Next Day/].map(name => button(name).disabled);
        expect(buttons()).toEqual([false, true, false]);
        fireEvent.click(button(/Play/));
        expect(buttons()).toEqual([true, false, true]);
        act(() => { game.gameClock.forceStopTimer('test'); });
        fireEvent.click(button(/Pause/));
        expect(buttons()).toEqual([true, true, true]);
    });

    test('presets and privileges on the character screen', () => {
        renderGame();
        fireEvent.click(button(LEADER_PRESETS[1].name));
        expect(character.traitGroups.abilityTrait.trait).toBeInstanceOf(LEADER_PRESETS[1].traits[1]);
        expect(button('+').disabled).toBe(true); // All privileges are given
        fireEvent.click(button('-'));
        expect(button('+').disabled).toBe(false);
        fireEvent.click(button('Confirm Privilege Changes'));
        expect(button('Confirm Privilege Changes').disabled).toBe(true);
    });

    test('after the first day, the presets are disabled and the traits can no longer be opened', () => {
        renderGame();
        expect(button(LEADER_PRESETS[1].name).disabled).toBe(false);
        act(() => { game.gameClock.forceTick(); uiTimer.forceTick(); });
        fireEvent.click(screen.getByText(/Ability/i)); // Would open the list of choices
        expect(button(LEADER_PRESETS[1].name).disabled).toBe(true);
        expect(screen.queryByRole('combobox')).toBeNull();
    });

    test('research', () => {
        getAmount(player, Resources.research).setNewBaseValue(100, 'test');
        renderGame();
        fireEvent.click(screen.getByText(/📜 Research/));
        const research = button('Research');
        expect(research.disabled).toBe(false);
        fireEvent.click(research);
        expect(faction.researchTree.agriculture[0].researched).toBe(true);
        expect(button('Research').disabled).toBe(true); // Nothing left to pay the next one
    });
});

test('all actions are tested here', () => {
    expect(Object.keys(playerActions).filter(name => !tested.has(name))).toEqual([]);
});
