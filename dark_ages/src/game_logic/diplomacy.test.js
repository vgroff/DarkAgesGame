/**
 * diplomacy.test.js
 *
 * Trade agreements between the player's settlement and the NPC one, and which of them the NPC accepts.
 */

import Game from './game';
import { npcWillAcceptTrade, TradeAgreement } from './diplomacy';
import { Resources } from './settlement/resource';
import { knownBug, setValue } from './settlement/resourceTestHelpers';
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
    /** An NPC that makes `food` and `iron` per person */
    function makeNpc({ food, iron, population = 40 }) {
        const { game } = setUp();
        const npc = game.settlements[1];
        const getBuilding = resource => npc.resourceBuildings.find(building => building.outputResource === resource);
        [npc.populationSizeInternal, npc.populationSizeExternal].forEach(variable => setValue(variable, population));
        const people = npc.populationSizeExternal.currentValue;
        [[Resources.food, food], [Resources.iron, iron]].forEach(([resource, amount]) => {
            const building = getBuilding(resource);
            building.totalProduction = { currentValue: amount * people }; // Only its value matters
        });
        return npc;
    }

    test('it wants at least 1.2 times as much efficiency in one as in the other, per person', () => {
        const accepts = npc => [npcWillAcceptTrade(npc, Resources.food, Resources.iron), npcWillAcceptTrade(npc, Resources.iron, Resources.food)];
        expect(accepts(makeNpc({ food: 1, iron: 1 }))).toEqual([false, false]);
        expect(accepts(makeNpc({ food: 1.19, iron: 1 }))).toEqual([false, false]);
        [10, 40].forEach(population => {
            expect(accepts(makeNpc({ food: 1.21, iron: 1, population })).filter(Boolean)).toHaveLength(1);
            expect(accepts(makeNpc({ food: 1, iron: 1.21, population })).filter(Boolean)).toHaveLength(1);
        });
    });

    test('it refuses goods that none of its buildings makes', () => {
        const npc = makeNpc({ food: 1, iron: 1 });
        expect(npcWillAcceptTrade(npc, Resources.ironSpears, Resources.iron)).toBe(false);
        expect(npcWillAcceptTrade(npc, Resources.iron, Resources.ironSpears)).toBe(false);
    });

    knownBug('it gives what it makes easily for what it cannot make well', () => {
        // It is the other way around: it takes food, of which it has plenty, for iron, which it hardly makes
        const npc = makeNpc({ food: 2, iron: 0.1 });
        expect(npcWillAcceptTrade(npc, Resources.iron, Resources.food)).toBe(true);
        expect(npcWillAcceptTrade(npc, Resources.food, Resources.iron)).toBe(false);
    });
});
