/**
 * faction.test.js
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Game from './game';
import { FactionComponent } from './characterUI';
import { Resources } from './settlement/resource';
import { MarketResourceComponent } from './settlement/market';
import { updateWarnings } from './warnings';
import { daysUntilBankrupt } from './hud';
import { roundNumber } from './utils';
import { VariableModifier, subtraction } from './UIUtils';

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

function makeGame(scenario = {}) {
    return new Game({
        id: 'factionUnitTest', startingPopulation: 40, startingTreasury: 100, skipTraitSelection: true,
        legitimacyBonus: 2, eventBanUntilDay: 1e9, ...scenario,
    });
}

// Jest runs out of memory printing settlements and characters, so those are compared by name
const getNames = list => list.map(item => item.name);

/** Makes a settlement buy or sell a resource that nobody uses, and gives it some */
function trade(settlement, kind) {
    settlement.resourceStorages.find(storage => storage.resource === Resources.iron).amount.setNewBaseValue(100, 'test');
    const iron = settlement.market.marketResources.find(marketResource => marketResource.resource === Resources.iron);
    iron[{ buy: 'buyProp', sell: 'desiredSellProp' }[kind]].setNewBaseValue(0.1, 'test');
    return iron;
}

describe('You can\'t spend past 0 (questions 35 and 58)', () => {
    /** Wants to buy a lot of iron and stone, which nobody makes or uses */
    function buyALot(gold) {
        const game = makeGame({ startingTreasury: gold });
        const [settlement] = game.settlements;
        const faction = game.playerCharacter.faction;
        const goods = [Resources.iron, Resources.stone].map(resource => settlement.market.find(resource));
        goods.forEach(good => good.buyProp.setNewBaseValue(0.4, 'test'));
        return { game, settlement, faction, goods };
    }

    test('buys only what the treasury can pay, the same part of each good, and the rest waits', () => {
        const { game, faction, goods } = buyALot(10);
        const wanted = goods.reduce((total, good) => total + good.wantedBuyCosts.currentValue, 0);
        expect(wanted).toBeGreaterThan(10);
        expect(faction.shareOfPurchasesPaid.currentValue).toBeCloseTo(10 / wanted);
        goods.forEach(good => expect(good.buyAmount.currentValue).toBeCloseTo(good.wantedBuyAmount.currentValue * 10 / wanted));
        expect(game.treasury.currentValue).toBeCloseTo(0); // What the treasury will have at the end of the day
        game.gameClock.forceTick();
        expect(game.bankrupt.currentValue).toBe(0);
        expect(game.treasury.baseValue).toBeGreaterThan(-1e-9);
        // Nothing is cancelled: what you chose stays, and is bought once there is gold
        goods.forEach(good => expect(good.buyProp.baseValue).toBe(0.4));
        game.playerCharacter.faction.addToTreasury(1000, 'test');
        expect(faction.shareOfPurchasesPaid.currentValue).toBe(1);
        goods.forEach(good => expect(good.buyAmount.currentValue).toBeCloseTo(good.wantedBuyAmount.currentValue));
    });

    test('today\'s income from sales pays too', () => {
        const { game, settlement, faction, goods } = buyALot(0);
        expect(goods[0].buyAmount.currentValue).toBe(0);
        const { marketSellIncome } = trade(settlement, 'sell'); // Iron: so it stops buying iron, and sells it
        goods[0].buyProp.setNewBaseValue(0, 'test');
        expect(marketSellIncome.currentValue).toBeGreaterThan(0);
        expect(faction.goldForPurchases.currentValue).toBeCloseTo(marketSellIncome.currentValue);
        expect(goods[1].buyAmount.currentValue).toBeGreaterThan(0);
        expect(game.treasury.currentValue).toBeCloseTo(0);
    });

    test('with more than enough gold, everything is bought, and the tooltips say where the numbers come from', () => {
        const { faction, goods } = buyALot(10000);
        expect(faction.shareOfPurchasesPaid.currentValue).toBe(1);
        goods.forEach(good => expect(good.buyAmount.currentValue).toBeCloseTo(good.wantedBuyAmount.currentValue));
        const sources = variable => variable.explanations.map(({ variable }) => variable).filter(Boolean);
        expect(sources(goods[0].buyAmount)).toEqual(expect.arrayContaining([goods[0].wantedBuyAmount]));
        expect(sources(faction.shareOfPurchasesPaid)).toEqual(expect.arrayContaining([faction.goldForPurchases, faction.wantedPurchaseCosts]));
        expect(sources(faction.goldForPurchases)).toContain(faction.treasuryAtStartOfDay);
    });

    test('with nothing to buy and no gold, nothing is divided by 0', () => {
        const { faction, goods } = buyALot(0);
        goods.forEach(good => good.buyProp.setNewBaseValue(0, 'test'));
        expect(faction.wantedPurchaseCosts.currentValue).toBe(0.001);
        expect(faction.shareOfPurchasesPaid.currentValue).toBe(0);
    });
});

describe('Faction treasury', () => {
    test('each faction gets the market income of its own settlements', () => {
        const game = makeGame();
        const [player, npc] = [game.playerCharacter.faction, game.npcCharacter.faction];
        const [before, npcBefore] = [player, npc].map(faction => faction.treasury.expectedChange);
        const { netIncome } = trade(game.settlements[1], 'sell');
        expect(netIncome.currentValue).toBeGreaterThan(0);
        expect(player.treasury.expectedChange).toBe(before);
        expect(npc.treasury.expectedChange).toBeCloseTo(npcBefore + netIncome.currentValue);
        trade(game.settlements[0], 'sell');
        expect(player.treasury.expectedChange).toBeGreaterThan(before);
        expect(game.treasury === player.treasury).toBe(true);
    });

    test('one faction going bankrupt does not stop the purchases of another', () => {
        const game = makeGame();
        game.settlements[1].addToTreasury(100, 'so that it can pay for its purchases');
        const [bought, npcBought] = game.settlements.map(settlement => trade(settlement, 'buy').buyAmount);
        game.settlements[0].addToTreasury(-150, 'test');
        expect(game.treasury.baseValue).toBe(-50);
        expect(game.bankrupt.currentValue).toBe(1);
        expect(bought.currentValue).toBe(0);
        expect(npcBought.currentValue).toBeGreaterThan(0);
        game.settlements[0].addToTreasury(60, 'test');
        expect(game.bankrupt.currentValue).toBe(0);
        expect(bought.currentValue).toBeGreaterThan(0);
    });

    test('while bankrupt, the purchases that were chosen are shown as paused, and a message says when they resume', () => {
        const game = makeGame();
        game.gameMessages = [];
        const iron = trade(game.settlements[0], 'buy');
        const showLine = () => {
            const { container, unmount } = render(<MarketResourceComponent marketResource={iron} buyRule={{ allowed: true }} sellRule={{ allowed: true }} buyFromMarket={() => {}} />);
            const text = container.textContent;
            unmount();
            return text;
        };
        expect(showLine()).not.toMatch(/paused/);
        game.settlements[0].addToTreasury(-150, 'test');
        updateWarnings(game);
        expect(showLine()).toMatch(/\(0\.1 chosen, paused while bankrupt\)/);
        game.gameMessages = [];
        game.settlements[0].addToTreasury(60, 'test');
        updateWarnings(game);
        expect(showLine()).not.toMatch(/paused/);
        expect(game.gameMessages).toEqual(['You are no longer bankrupt, so the market buys again what you chose: iron (0.1 per inhabitant per day in Village 1).']);
    });

    test('when the trade factor lowers the most you can buy, the market says so, not that you are bankrupt (play test round 3, a blizzard)', () => {
        const game = makeGame();
        const iron = trade(game.settlements[0], 'buy');
        iron.buyProp.setNewBaseValue(iron.buyProp.max.currentValue, 'test'); // As much as possible, and then a blizzard
        game.settlements[0].tradeFactor.addModifier(new VariableModifier({ name: 'blizzard', startingValue: 0.5, type: subtraction }));
        expect(iron.buyProp.max.currentValue).toBeLessThan(iron.buyProp.baseValue);
        expect(game.bankrupt.currentValue).toBe(0);
        const { container } = render(<MarketResourceComponent marketResource={iron} buyRule={{ allowed: true }} sellRule={{ allowed: true }} buyFromMarket={() => {}} />);
        expect(container.textContent).toContain(`(${roundNumber(iron.buyProp.baseValue, 2)} chosen, at most ${roundNumber(iron.buyProp.max.currentValue, 2)} now: the market amount factor, from the trade factor)`);
        expect(container.textContent).not.toMatch(/bankrupt/);
    });

    test.each([
        [0.5, -1, 1], [1.5, -1, 2], [10, -1, 11], [35, -1, 36], [36, -1, null], [35, -0.002, null], [10, 0, null], [10, 1, null], [-5, -1, null],
    ])('the countdown to bankruptcy with %d gold and %d a day is %p days', (gold, change, days) => {
        expect(daysUntilBankrupt({ baseValue: gold, expectedChange: change })).toBe(days);
    });

    test('after a rebellion the settlement trades for its new faction, which takes half of the gold', () => {
        const game = makeGame();
        const village = game.settlements[0];
        game.settlements[1].setLeader(game.playerCharacter); // So that it is not game over
        const player = game.playerCharacter.faction;
        expect(getNames(player.settlements)).toEqual(['Village 1', 'Village 2']);
        const { buyAmount, netIncome } = trade(village, 'buy');
        game.settlements[1].market.marketResources.forEach(resource => resource.desiredSellProp.setNewBaseValue(0, 'test'));
        village.rebel();

        const rebels = village.leader.faction;
        expect(rebels === player).toBe(false);
        expect(getNames(player.settlements)).toEqual(['Village 2']);
        expect(player.treasury.baseValue).toBe(50);
        expect(player.treasury.modifiers[0].variable.currentValue).toBe(0);
        expect(rebels.treasury.baseValue).toBe(50);
        expect(rebels.treasury.modifiers[0].variable.currentValue).toBeCloseTo(netIncome.currentValue);

        game.settlements[1].addToTreasury(-150, 'test');
        expect(buyAmount.currentValue).toBeGreaterThan(0);
        village.addToTreasury(-51, 'test');
        expect(buyAmount.currentValue).toBe(0);
    });

    test('rebels do not take over any debt', () => {
        const game = makeGame();
        const village = game.settlements[0];
        game.settlements[1].setLeader(game.playerCharacter);
        village.addToTreasury(-120, 'test');
        village.rebel();
        expect(game.treasury.baseValue).toBe(-20);
        expect(village.leader.faction.treasury.baseValue).toBe(0);
    });

    test('market income is banked every day', () => {
        const game = makeGame({ playerTerrain: 'NoTerrain' });
        const { netIncome } = trade(game.settlements[0], 'sell');
        game.gameClock.forceTick();
        const before = game.treasury.baseValue;
        const income = game.treasury.expectedChange;
        expect(income).toBeGreaterThanOrEqual(netIncome.currentValue);
        expect(netIncome.currentValue).toBeGreaterThan(0);
        game.gameClock.forceTick();
        expect(game.treasury.baseValue).toBeCloseTo(before + income, 1);
    });
});

test('a leader is in the faction only once', () => {
    const { playerCharacter } = makeGame();
    expect(getNames(playerCharacter.faction.members)).toEqual([playerCharacter.name]);
});

describe('FactionComponent', () => {
    test('privileges stay between none and the highest level', () => {
        const game = makeGame();
        const { faction } = game.playerCharacter;
        const getNums = () => faction.privileges.map(privilege => privilege.num);
        const { rerender } = render(<FactionComponent game={game} faction={faction} />);
        const click = (label, index) => {
            fireEvent.click(screen.getAllByText(label)[index]);
            rerender(<FactionComponent game={game} faction={faction} />);
        };
        expect(getNums()).toEqual([4, 0, 0]);
        click('-', 1);
        expect(getNums()).toEqual([4, 0, 0]);
        click('-', 0);
        click('-', 0);
        click('+', 1);
        click('+', 1); // There is only one level of citizen privileges
        expect(getNums()).toEqual([2, 1, 0]);
    });
});
