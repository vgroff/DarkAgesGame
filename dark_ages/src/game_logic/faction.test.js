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
