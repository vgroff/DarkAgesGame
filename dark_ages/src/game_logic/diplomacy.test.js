/**
 * diplomacy.test.js
 *
 * Trade agreements between the player's settlement and the NPC one, and which of them the NPC accepts (plans/npc_trade_acceptance.md).
 */

import Game from './game';
import { DIPLOMACY_TRADE_SCALE, judgeForProposer, judgeTrade, TradeAgreement } from './diplomacy';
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
function setUp({ playerIron = 20, npcStone = 20, judge, onShortfall } = {}) {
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
        toResource: Resources.stone, toAmount: 8, gameClock: game.gameClock, onCancel, judge, onShortfall,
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

    test('is judged again before each delivery, and cancelled with the reason if the neighbour no longer wants it (question 42)', () => {
        let refusal = null;
        const judge = jest.fn(() => refusal);
        const { game, agreement, amounts, skipYear, onCancel } = setUp({ judge });
        skipYear();
        expect(judge).toHaveBeenCalledTimes(1);
        expect(judge.mock.calls[0][0]).toBe(agreement);
        expect(amounts().playerStone).toBe(8);
        refusal = 'Too little for it';
        const before = amounts();
        skipYear();
        expect(amounts()).toEqual(before);
        expect(agreement.active).toBe(false);
        expect(onCancel.mock.calls[0][1]).toBe(`${game.settlements[1].name} judged it again before the delivery, and no longer wants it. Too little for it`);
    });

    test(`warns ${TradeAgreement.WARNING_DAYS} days before a delivery that the stock and its daily change won't make, once`, () => {
        const onShortfall = jest.fn();
        const { game, storages } = setUp({ playerIron: 6, onShortfall });
        storages.playerIron.addDemand('test', new Variable({ name: 'test use', startingValue: 0.5 }));
        const tickTo = day => { while (game.gameClock.currentValue < day) game.gameClock.forceTick(); };
        tickTo(daysInYear - TradeAgreement.WARNING_DAYS - 1);
        expect(onShortfall).not.toHaveBeenCalled(); // 6 - 0.5 a day would still be too little, but it is too early
        tickTo(daysInYear - TradeAgreement.WARNING_DAYS);
        expect(onShortfall).toHaveBeenCalledTimes(1);
        const [, { expected, daysLeft }] = onShortfall.mock.calls[0];
        expect(daysLeft).toBe(TradeAgreement.WARNING_DAYS);
        // At the delivery, the stock has changed once for each day left
        expect(expected).toBeCloseTo(storages.playerIron.amount.baseValue - 0.5 * daysLeft);
        tickTo(daysInYear - 1);
        expect(onShortfall).toHaveBeenCalledTimes(1);
    });

    test('no warning when there will be enough', () => {
        const onShortfall = jest.fn();
        const { skipYear } = setUp({ onShortfall });
        skipYear();
        expect(onShortfall).not.toHaveBeenCalled();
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
    // Iron and stone: nobody makes or uses them at the start
    function setUpNpc() {
        const { game, storages } = setUp();
        const [player, npc] = game.settlements;
        // Traits add to the diplomacy of the leader. Moves its base so that it is `value`
        const setDiplomacy = value => {
            const { diplomacy } = player.leader;
            diplomacy.setNewBaseValue(diplomacy.baseValue + value - diplomacy.currentValue, 'test');
            expect(diplomacy.currentValue).toBeCloseTo(value, 10);
        };
        setDiplomacy(0);
        const prices = resource => npc.market.find(resource);
        const middle = resource => (prices(resource).marketSellPrice.currentValue + prices(resource).marketBuyPrice.currentValue) / 2;
        const judge = (offerAmount, requestAmount) => judgeTrade(npc,
            { proposer: player, offerResource: Resources.iron, offerAmount, requestResource: Resources.stone, requestAmount });
        const accepts = (offerAmount, requestAmount) => {
            const { worth, cost, deliverable } = judge(offerAmount, requestAmount);
            return worth.currentValue >= cost.currentValue && deliverable.currentValue >= requestAmount;
        };
        return { player, npc, storages, prices, middle, judge, accepts, setDiplomacy };
    }

    test('what it gets must be worth at least what it gives, both at the middle price of its market (question 65)', () => {
        const { middle, judge, accepts } = setUpNpc();
        const ironPrice = middle(Resources.iron);
        const stonePrice = middle(Resources.stone);
        const { worth, cost } = judge(10, 7);
        expect(worth.currentValue).toBeCloseTo(10 * ironPrice);
        expect(cost.currentValue).toBeCloseTo(7 * stonePrice);
        // The amounts matter: it accepts from the amount of iron that is worth as much as 10 stone
        const enough = Math.ceil(10 * stonePrice / ironPrice);
        expect([accepts(enough - 1, 10), accepts(enough, 10)]).toEqual([false, true]);
        expect(accepts(1, 100)).toBe(false);
    });

    test('the diplomacy of your leader makes what you offer worth more to it, and what you ask for cost it less (question 64)', () => {
        const { middle, judge, setDiplomacy } = setUpNpc();
        setDiplomacy(0.7);
        const { worth, cost } = judge(10, 10);
        expect(worth.currentValue).toBeCloseTo(10 * middle(Resources.iron) * (1 + 0.7 * DIPLOMACY_TRADE_SCALE));
        expect(cost.currentValue).toBeCloseTo(10 * middle(Resources.stone) * (1 - 0.7 * DIPLOMACY_TRADE_SCALE));
        // The tooltips go down to the diplomacy
        setDiplomacy(0.2);
        expect(worth.currentValue).toBeCloseTo(10 * middle(Resources.iron) * (1 + 0.2 * DIPLOMACY_TRADE_SCALE));
    });

    test('whether it is running out of a good doesn\'t matter any more', () => {
        const { npc, storages, judge } = setUpNpc();
        const before = judge(10, 10).worth.currentValue;
        setValue(storages.npcIron.amount, 20);
        npc.resourceStorages.find(storage => storage.resource === Resources.iron).addDemand('test', new Variable({ name: 'test use', startingValue: 1 }));
        expect(judge(10, 10).worth.currentValue).toBeCloseTo(before);
    });

    test('for you, a deal is valued at the middle prices of your own market', () => {
        const { player } = setUpNpc();
        const middle = resource => { const m = player.market.find(resource); return (m.marketSellPrice.currentValue + m.marketBuyPrice.currentValue) / 2; };
        const { worth, cost } = judgeForProposer({ proposer: player, offerResource: Resources.iron, offerAmount: 10, requestResource: Resources.stone, requestAmount: 4 });
        expect(worth.currentValue).toBeCloseTo(4 * middle(Resources.stone));
        expect(cost.currentValue).toBeCloseTo(10 * middle(Resources.iron));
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
