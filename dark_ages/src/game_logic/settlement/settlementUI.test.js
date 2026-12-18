/**
 * settlementUI.test.js
 *
 * Smoke tests for the settlement screens: every tab renders, and its main buttons do something.
 */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import Game from '../game';
import { getTradeTerms } from '../diplomacy';
import { roundNumber } from '../utils';
import { Farm, Housing, LumberjacksHut, Roads, Storage, WeaponMaker } from './building';
import { Resources } from './resource';
import { SettlementComponent } from './settlementUI';

// jsdom doesn't have these, and variable.js uses them
global.URL.createObjectURL = () => 'blob:mock';
global.URL.revokeObjectURL = () => {};

const SCENARIO = {
    id: 'settlementUITest',
    startingPopulation: 40,
    skipTraitSelection: true,
    playerTerrain: 'NoTerrain',
    startingResources: {
        [Resources.wood.name]: 300,
        [Resources.food.name]: 400,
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
beforeEach(() => {
    ['log', 'warn'].forEach(level => jest.spyOn(console, level).mockImplementation(() => {}));
    game = new Game(SCENARIO);
    [player, npc] = game.settlements;
});

const renderSettlement = (settlement, setSelected = () => {}) => render(
    <SettlementComponent settlement={settlement} game={game} setSelected={setSelected} />
);
const openTab = name => fireEvent.click(screen.getByRole('tab', { name }));
const button = name => screen.getAllByRole('button', { name })[0];

describe('production tab', () => {
    test('a stock stays on the screen at 0 if it was held once, or is traded (open question 72)', () => {
        const { isStockShown } = require('../playerActions');
        const storageOf = resource => player.resourceStorages.find(storage => storage.resource === resource);
        const stone = storageOf(Resources.stone);
        expect(stone.heldOnce).toBe(true); // From the start
        stone.amount.setNewBaseValue(0, 'a raid');
        expect(isStockShown(player, stone)).toBe(true);
        renderSettlement(player);
        expect(screen.getByText(/^🪨 Stone:/)).toBeInTheDocument();
        // Never held, can't be made and not traded: not shown
        const steel = storageOf(Resources.steelWeaponry);
        expect([steel.heldOnce, isStockShown(player, steel)]).toEqual([false, false]);
        expect(screen.queryByText(/Steel weaponry:/i)).toBeNull();
        steel.amount.setNewBaseValue(2, 'test');
        steel.amount.setNewBaseValue(0, 'test');
        expect([steel.heldOnce, isStockShown(player, steel)]).toEqual([true, true]);
        // A good that is bought or sold, also if it was never held
        const iron = storageOf(Resources.iron);
        iron.amount.setNewBaseValue(0, 'test');
        iron.heldOnce = false;
        const marketResource = player.market.marketResources.find(({ resource }) => resource === Resources.iron);
        expect(isStockShown(player, iron)).toBe(false);
        marketResource.buyProp.setNewBaseValue(0.01, 'test');
        expect(isStockShown(player, iron)).toBe(true);
    });

    test('a scenario that sets a starting good to 0 did not hold it (open question 72)', () => {
        const zeroed = new Game({ ...SCENARIO, startingResources: { ...SCENARIO.startingResources, [Resources.stoneBricks.name]: 0 } });
        const bricks = zeroed.settlements[0].resourceStorages.find(storage => storage.resource === Resources.stoneBricks);
        expect(bricks.heldOnce).toBe(false);
    });

    test('shows the settlement, its buildings and its resources', () => {
        renderSettlement(player);
        expect(screen.getByText(player.name)).toBeInTheDocument();
        expect(screen.getByText(/Farm/)).toBeInTheDocument();
        expect(screen.getByText('Rationing')).toBeInTheDocument();
        expect(screen.getByText('Resources')).toBeInTheDocument();
    });

    test('build and demolish change the size of a building', () => {
        renderSettlement(player);
        const storage = player.getBuildingByName(Storage.name); // The first building on the screen
        fireEvent.click(button('Build'));
        expect(storage.size.currentValue).toBe(4);
        fireEvent.click(button('Demolish'));
        expect(storage.size.currentValue).toBe(3);
    });

    test('auto-assign gives everyone a job', () => {
        renderSettlement(player);
        act(() => player.addWorkersToBuilding(player.getBuildingByName(Farm.name), -3));
        expect(player.unemployed.currentValue).toBe(3);
        fireEvent.click(screen.getByRole('checkbox'));
        expect(player.autoManageUnemployed).toBe(true);
        expect(player.unemployed.currentValue).toBe(0);
    });

    test('clicking the leader selects them', () => {
        const setSelected = jest.fn();
        renderSettlement(player, setSelected);
        fireEvent.click(screen.getByText(player.leader.name));
        expect(setSelected).toHaveBeenCalledWith(player.leader);
    });

    test('the settlement of an NPC has no controls, but you can propose a trade there', () => {
        renderSettlement(npc);
        expect(screen.queryByRole('button', { name: 'Build' })).toBeNull();
        expect(screen.queryByRole('checkbox')).toBeNull();
        expect(screen.getByText('Diplomacy')).toBeInTheDocument();
        fireEvent.click(button('Propose Trade'));
        expect(screen.getByText(`Propose Trade with ${npc.name}`)).toBeInTheDocument();
        expect(button('Confirm')).toBeDisabled();
    });

    test('a trade can be agreed and cancelled', () => {
        // Food is worth more to the NPC than research, and it has plenty of research
        renderSettlement(npc);
        fireEvent.click(button('Propose Trade'));
        const [offer, request] = within(screen.getByRole('presentation')).getAllByRole('combobox');
        fireEvent.change(offer, { target: { value: Resources.food.name } });
        fireEvent.change(request, { target: { value: Resources.research.name } });
        expect(screen.getByText(/✓ The NPC will accept/)).toBeInTheDocument();
        expect(screen.getByText(/Worth to them/)).toBeInTheDocument();
        fireEvent.click(button('Confirm'));
        expect(game.tradeAgreements).toHaveLength(1);
        fireEvent.click(screen.getAllByRole('button', { name: 'Cancel', hidden: true })[0]);
        expect(game.tradeAgreements).toHaveLength(0);
    });

    test('the trade window shows the numbers with which the NPC judges the offer', () => {
        renderSettlement(npc);
        fireEvent.click(button('Propose Trade'));
        const [offer, request] = within(screen.getByRole('presentation')).getAllByRole('combobox');
        fireEvent.change(offer, { target: { value: Resources.food.name } });
        fireEvent.change(request, { target: { value: Resources.research.name } });
        const [, requestAmount] = within(screen.getByRole('presentation')).getAllByRole('spinbutton');
        fireEvent.change(requestAmount, { target: { value: '100' } });
        const { worth, cost } = getTradeTerms(npc);
        expect(cost.baseValue).toBe(100);
        const shown = [worth, cost].map(variable => roundNumber(variable.currentValue, 2));
        shown.forEach(number => expect(screen.getAllByText(String(number)).length).toBeGreaterThan(0));
        expect(screen.getByText(new RegExp(`worth ${shown[0]} to it, and what you ask for ${shown[1]}`))).toBeInTheDocument();
        expect(button('Confirm')).toBeDisabled();
    });

    test('the trade window warns when you give much more than you get, but lets you propose it (question 65)', () => {
        renderSettlement(npc);
        fireEvent.click(button('Propose Trade'));
        const [offer, request] = within(screen.getByRole('presentation')).getAllByRole('combobox');
        fireEvent.change(offer, { target: { value: Resources.food.name } });
        fireEvent.change(request, { target: { value: Resources.research.name } });
        expect(screen.queryByText(/times as much as you get/)).toBeNull();
        const [offerAmount, requestAmount] = within(screen.getByRole('presentation')).getAllByRole('spinbutton');
        fireEvent.change(offerAmount, { target: { value: '100' } });
        fireEvent.change(requestAmount, { target: { value: '1' } });
        expect(screen.getByText(/You give [\d.]+ times as much as you get/)).toBeInTheDocument();
        expect(screen.getByText(/Worth to you/)).toBeInTheDocument();
        expect(button('Confirm')).not.toBeDisabled();
    });
});

describe('choosing another settlement', () => {
    const show = settlement => <SettlementComponent settlement={settlement} game={game} setSelected={() => {}} />;

    test.each(['Production', 'Military'])('shows everything of the new one right away, on the %s tab', tab => {
        player.getBuildingByName(Farm.name).forceNewSize(7);
        const { container, rerender, unmount } = render(show(player));
        openTab(tab);
        rerender(show(npc));
        const shown = container.textContent;
        unmount();
        const fresh = render(show(npc));
        openTab(tab);
        expect(shown).toBe(fresh.container.textContent);
    });

    test('also in the tooltip of a building', async () => {
        player.getBuildingByName(Farm.name).forceNewSize(7);
        const { rerender } = render(show(player));
        rerender(show(npc));
        fireEvent.mouseOver(screen.getByText(/🌾 Farm/));
        const { size } = npc.getBuildingByName(Farm.name);
        expect(size.currentValue).not.toBe(7);
        expect(await screen.findByRole('tooltip')).toHaveTextContent(`building size: ${size.currentValue}`);
    });

    test('lets go of the old one', () => {
        const { happiness } = player;
        const { size } = player.getBuildingByName(Farm.name);
        const before = [happiness, size].map(variable => variable.subscriptions);
        const { rerender } = render(show(player));
        rerender(show(npc));
        expect([happiness, size].map(variable => variable.subscriptions)).toEqual(before);
    });
});

describe('trading tab', () => {
    test('buying and selling', () => {
        renderSettlement(player);
        openTab('Trading');
        const { buyProp, desiredSellProp } = player.market.marketResources.find(mr => mr.resource === Resources.food);
        fireEvent.click(button('Buy'));
        expect(buyProp.currentValue).toBeCloseTo(0.01);
        fireEvent.click(button('Sell'));
        fireEvent.click(button('Sell'), { ctrlKey: true });
        expect(buyProp.currentValue).toBe(0);
        expect(desiredSellProp.currentValue).toBeCloseTo(0.05);
    });

    test('while bankrupt, Buy is disabled and says why, and what you would buy is still shown', async () => {
        renderSettlement(player);
        openTab('Trading');
        fireEvent.click(button('Buy'));
        act(() => { game.treasury.setNewBaseValue(-1, 'test'); });
        openTab('Production');
        openTab('Trading');
        expect(button('Buy').disabled).toBe(true);
        expect(button('Sell').disabled).toBe(false);
        expect(screen.getAllByText(/purchases of .* per inhabitant per day/i).length).toBeGreaterThan(0);
        fireEvent.mouseOver(button('Buy').parentElement);
        expect(await screen.findByText(/You can't buy while you are bankrupt/)).toBeInTheDocument();
    });

    const storageOf = resource => player.resourceStorages.find(storage => storage.resource === resource);

    test('lists what is in store, also what you can\'t make (question 66)', () => {
        renderSettlement(player);
        openTab('Trading');
        expect(screen.queryByText(/steel weaponry market sell price/i)).toBeNull();
        act(() => { storageOf(Resources.steelWeaponry).amount.setNewBaseValue(10, 'test'); });
        openTab('Production');
        openTab('Trading');
        expect(screen.getByText(/steel weaponry market sell price/i)).toBeInTheDocument();
    });

    test('without roads, shows what overflows and is sold (question 54)', () => {
        player.getBuildingByName(Roads.name).forceNewSize(0);
        const stone = storageOf(Resources.stone);
        stone.amount.setNewBaseValue(stone.totalStorage.currentValue, 'full');
        stone.deliver(20, 'test');
        renderSettlement(player);
        openTab('Trading');
        expect(screen.getByText(/Build Roads to unlock trading. What doesn't fit in the storage is still sold:/)).toBeInTheDocument();
        expect(screen.getByText(/auto-sell overflow income from stone/i)).toBeInTheDocument();
        expect(screen.queryByText(/food market sell price/i)).toBeNull();
    });

    test('needs roads', () => {
        player.getBuildingByName(Roads.name).forceNewSize(0);
        renderSettlement(player);
        openTab('Trading');
        expect(screen.getByText('Build Roads to unlock trading.')).toBeInTheDocument();
    });
});

describe('military tab', () => {
    test('arming and disarming soldiers', () => {
        renderSettlement(player);
        openTab('Military');
        fireEvent.click(button('+1'));
        expect(player.soldiers.currentValue).toBe(1);
        expect(screen.getByText('1 armed')).toBeInTheDocument();
        expect(button('+5')).toBeDisabled(); // Not enough weapons
        fireEvent.click(button('-1'));
        expect(player.soldiers.currentValue).toBe(0);
    });

    test('the army of an NPC can be seen, but not changed', () => {
        renderSettlement(npc);
        openTab('Military');
        expect(screen.getByText('Weapon stockpiles')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: '+1' })).toBeNull();
    });
});
