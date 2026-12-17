/**
 * diplomacy.test.js
 *
 * Trade agreements between the player's settlement and the NPC one, and which of them the NPC accepts (plans/npc_trade_acceptance.md).
 */

import Game from './game';
import { judgeTrade, TradeAgreement } from './diplomacy';
import { Variable } from './UIUtils';
import { Resources } from './settlement/resource';
import { setValue } from './settlement/resourceTestHelpers';
import { daysInYear } from './seasons';

beforeAll(() => {
    global.URL.createObjectURL = () => 'blob:mock';
    global.URL.revokeObjectURL = () => {};
    jest.useFakeTimers();
});
afterAll(() => {
    jest.useRealTimers();
});
beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
    jest.restoreAllMocks();
});

const getStorage = (settlement, resource) => settlement.resourceStorages.find(storage => storage.resource === resource);

/** The player gives 5 iron for 8 stone, resources which nobody makes or uses at the start of the game. */
function setUp({ playerIron = 20, npcStone = 20 } = {}) {
    const game = new Game({
        id: 'diplomacyUnitTest', startingPopulation: 20, startingTreasury: 100, skipTraitSelection: true,
        legitimacyBonus: 2, eventBanUntilDay: 1e9,
    });
    const [player, npc] = game.settlements;
    const storages = {
        playerIron: getStorage(player, Resources.iron), playerStone: getStorage(player, Resources.stone),
        npcIron: getStorage(npc, Resources.iron), npcStone: getStorage(npc, Resources.stone),
    };
    Object.values(storages).forEach(storage => storage.amount.setNewBaseValue(0, 'test'));
    storages.playerIron.amount.setNewBaseValue(playerIron, 'test');
    storages.npcStone.amount.setNewBaseValue(npcStone, 'test');
    const onCancel = jest.fn();
    const agreement = new TradeAgreement({
        fromSettlement: player, toSettlement: npc, fromResource: Resources.iron, fromAmount: 5,
        toResource: Resources.stone, toAmount: 8, gameClock: game.gameClock, onCancel,
    });
    const amounts = () => Object.fromEntries(Object.entries(storages).map(([key, storage]) => [key, storage.amount.currentValue]));
    const skipYear = () => { for (let i = 0; i < daysInYear; i++) game.gameClock.forceTick(); };
    return { game, agreement, storages, amounts, skipYear, onCancel };
}

describe('TradeAgreement', () => {
    test('goods move in both directions, once a year', () => {
        const { game, agreement, amounts, skipYear } = setUp();
        for (let i = 0; i < daysInYear - 1; i++) game.gameClock.forceTick();
        expect(amounts()).toEqual({ playerIron: 20, playerStone: 0, npcIron: 0, npcStone: 20 });
        game.gameClock.forceTick();
        expect(amounts()).toEqual({ playerIron: 15, playerStone: 8, npcIron: 5, npcStone: 12 });
        skipYear();
        expect(amounts()).toEqual({ playerIron: 10, playerStone: 16, npcIron: 10, npcStone: 4 });
        expect(agreement.active).toBe(true);
    });

    test.each([
        ['the player lacks the goods', { playerIron: 4 }, 'iron'],
        ['the NPC lacks the goods', { npcStone: 7 }, 'stone'],
    ])('is cancelled without moving anything if %s', (_, stock, missing) => {
        const { agreement, amounts, skipYear, onCancel } = setUp(stock);
        const before = amounts();
        skipYear();
        expect(amounts()).toEqual(before);
        expect(agreement.active).toBe(false);
        expect(onCancel).toHaveBeenCalledTimes(1);
        expect(onCancel.mock.calls[0][1]).toContain(missing);
        skipYear();
        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    test('goods that do not fit in the store are sold', () => {
        const { game, storages, amounts, skipYear } = setUp();
        const max = storages.playerStone.totalStorage.currentValue;
        storages.playerStone.amount.setNewBaseValue(max - 3, 'test');
        skipYear();
        expect(amounts()).toMatchObject({ playerIron: 15, playerStone: max, npcStone: 12 });
        const { overflowSold, autoSellIncome, marketSellPrice } = game.settlements[0].market.marketResources.find(m => m.resource === Resources.stone);
        expect(overflowSold.currentValue).toBe(5);
        expect(autoSellIncome.currentValue).toBeCloseTo(5 * marketSellPrice.currentValue);
        game.gameClock.forceTick();
        expect(overflowSold.currentValue).toBe(0);
        expect(amounts().playerStone).toBe(max);
    });

    test('received goods are shared out on the same day', () => {
        const { storages, skipYear } = setUp();
        let sharedOut;
        storages.playerStone.updateDemands = () => { sharedOut = storages.playerStone.amount.baseValue; };
        skipYear();
        expect(sharedOut).toBe(8);
    });
});

describe('Which trades the NPC accepts', () => {
    // Iron and stone: nobody makes or uses them at the start, so the NPC isn't running out of either
    function setUpNpc() {
        const { game, storages } = setUp();
        const npc = game.settlements[1];
        const prices = resource => npc.market.find(resource);
        const judge = (offerAmount, requestAmount) => judgeTrade(npc,
            { offerResource: Resources.iron, offerAmount, requestResource: Resources.stone, requestAmount });
        const accepts = (offerAmount, requestAmount) => {
            const { worth, cost, deliverable } = judge(offerAmount, requestAmount);
            return worth.currentValue >= cost.currentValue && deliverable.currentValue >= requestAmount;
        };
        return { npc, storages, prices, judge, accepts };
    }

    test('what it gets must be worth at least what it gives, at its market sell prices', () => {
        const { prices, judge, accepts } = setUpNpc();
        const ironPrice = prices(Resources.iron).marketSellPrice.currentValue;
        const stonePrice = prices(Resources.stone).marketSellPrice.currentValue;
        const { worth, cost } = judge(10, 7);
        expect(worth.currentValue).toBeCloseTo(10 * ironPrice);
        expect(cost.currentValue).toBeCloseTo(7 * stonePrice);
        // The amounts matter: it accepts from the amount of iron that is worth as much as 10 stone
        const enough = Math.ceil(10 * stonePrice / ironPrice);
        expect([accepts(enough - 1, 10), accepts(enough, 10)]).toEqual([false, true]);
        expect(accepts(1, 100)).toBe(false);
    });

    test('a good that it is running out of is worth its market buy price to it', () => {
        const { npc, storages, prices, judge } = setUpNpc();
        const sold = judge(10, 10).worth.currentValue;
        setValue(storages.npcIron.amount, 20);
        npc.resourceStorages.find(storage => storage.resource === Resources.iron).addDemand('test', new Variable({ name: 'test use', startingValue: 1 }));
        const { worth } = judge(10, 10);
        expect(worth.currentValue).toBeCloseTo(10 * prices(Resources.iron).marketBuyPrice.currentValue);
        expect(worth.currentValue).toBeGreaterThan(sold);
    });

    test('it must be able to give the yearly amount: its stock, and what it gains in a year', () => {
        const { npc, storages, judge } = setUpNpc();
        expect(judge(100, 20).deliverable.currentValue).toBe(20);
        npc.resourceStorages.find(storage => storage.resource === Resources.stone).addDemand('test', new Variable({ name: 'test use', startingValue: 1 }));
        expect(judge(100, 20).deliverable.currentValue).toBe(20 - 1 - daysInYear);
    });

    test('the same Variables are used every time, so nothing is subscribed to twice', () => {
        const { prices, judge } = setUpNpc();
        const first = judge(10, 10);
        const subscribers = prices(Resources.iron).marketSellPrice.subscriptions.length;
        const second = judge(12, 3);
        expect([second.worth, second.cost, second.deliverable]).toEqual([first.worth, first.cost, first.deliverable]);
        expect(prices(Resources.iron).marketSellPrice.subscriptions).toHaveLength(subscribers);
    });
});
