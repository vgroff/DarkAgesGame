/**
 * eventsUI.test.js - renders the pop-ups of events and battles in their main states, and clicks through them.
 */

import React from 'react';
import { act, fireEvent as fireClick, render, screen } from '@testing-library/react';
import Game from '../game';
import { EventComponent } from './EventComponent';
import { Resources } from '../settlement/resource';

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
    jest.spyOn(console, 'error'); // React complains here about e.g. missing keys
});
afterEach(() => {
    expect(console.error.mock.calls).toEqual([]);
    jest.restoreAllMocks();
});

/** A game in which this event has just happened, and is shown to the player. */
function showEvent(name, soldiers = 0, startingTreasury = 100) {
    const game = new Game({ id: 'eventsUITest', startingPopulation: 60, startingTreasury, skipTraitSelection: true, legitimacyBonus: 2, eventBanUntilDay: 1e9 });
    const [settlement] = game.settlements;
    settlement.resourceStorages.find(({ resource }) => resource === Resources.ironSpears).amount.setNewBaseValue(soldiers, 'test');
    const event = settlement.settlementEvents.find(event => event.name === name);
    event.eventShouldFire = () => true;
    event.bannedUntil = -1e9;
    event.lastChecked = game.gameClock.currentValue;
    event.triggerChecks();
    const { rerender } = render(<EventComponent game={game} event={event} />);
    act(() => { jest.runOnlyPendingTimers(); }); // It opens by itself
    return { game, event, update: () => rerender(<EventComponent game={game} event={event} />) };
}

const click = text => fireClick.click(screen.getByText(text));
/** The text of the raid names the choices too */
const clickButton = name => fireClick.click(screen.getByRole('button', { name }));

test.each([
    ['crop blight', 'Wait it out'], ['iron mine shaft collapse', 'Do nothing'], ['pestilence', 'Quarantine the sick'], ['wolf attack', 'Hunt the wolves down'],
    ['court intrigue', 'Negotiate with them'], ['rats in storage', 'Acknowledge'], ['nomads arrive', 'Send them away'], ['bandit raid', /Pay tribute/],
    ['bandit raid', /Do nothing/],
])('%s: shows the choices, and afterwards what was chosen (%s)', (name, choiceName) => {
    const { event, update } = showEvent(name);
    expect(screen.getByText(`Event: ${name}`)).toBeTruthy();
    expect(event.read).toBe(true);
    clickButton(choiceName);
    update();
    expect(screen.getByText(/You chose to:/).textContent).toMatch(choiceName);
    expect(screen.queryByRole('button', { name: choiceName })).toBe(null);
    if (name === 'bandit raid') expect(screen.getByText(/gold paid|civilians killed/)).toBeTruthy();
    click('Close');
    expect(screen.queryByText(`Event: ${name}`)).toBe(null);
});

test.each(['local miracle', 'fire!', 'warm spell', 'merchant boom', 'hunting game surplus', 'dry hunting lands', 'blizzard'])('%s only informs the player', name => {
    showEvent(name);
    expect(screen.getByText(/will last for/)).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(1); // Close
});

test('a pop-up can be dragged by its title bar, and is back in the middle when it is opened again', () => {
    showEvent('fire!');
    const getTop = () => getComputedStyle(screen.getByText('Event: fire!').closest('.MuiBox-root')).top;
    expect(getTop()).toMatch(/50%/);
    const drag = () => {
        fireClick.mouseDown(screen.getByText('Event: fire!'), { clientX: 10, clientY: 10 });
        fireClick.mouseMove(window, { clientX: 15, clientY: 40 });
        fireClick.mouseUp(window);
        fireClick.mouseMove(window, { clientX: 500, clientY: 500 }); // No longer dragging
    };
    drag();
    expect(getTop()).toContain('30px');
    drag();
    expect(getTop()).toContain('60px');
    click('Close');
    click('Fire!');
    expect(getTop()).not.toContain('60px');
});

describe('battle', () => {
    test('skirmish, melee, victory, and then the event again', () => {
        jest.spyOn(Math, 'random').mockReturnValue(0.01);
        const { game, update } = showEvent('bandit raid', 12);
        clickButton('Fight them off');
        update();
        expect(screen.getByText('⚔ Battle: bandit raid')).toBeTruthy();
        click('Continue skirmishing');
        expect(screen.getByText(/Skirmish round/)).toBeTruthy();
        expect(screen.getByText('Last skirmish strategy roll')).toBeTruthy();
        expect(screen.queryByText('Hold the line')).toBe(null);
        click('Move in (melee)');
        while (screen.queryByText('Attempt a manoeuvre (strategy check)')) click('Attempt a manoeuvre (strategy check)');
        expect(screen.getByText('⚔ Victory!')).toBeTruthy();
        expect(screen.getByText(/your settlement is safe/)).toBeTruthy();
        expect(screen.getByText(/of the dead/).textContent).toBe('⚒ iron weaponry of the dead: 2 recovered, 0 broken');
        expect(game.gameClock.isForceStopped()).toBe(true);
        click('Close battle report');
        update();
        expect(screen.queryByText('⚔ Battle: bandit raid')).toBe(null);
        expect(screen.getByText(/You chose to:/).textContent).toContain('Fight them off');
        expect(game.gameClock.isForceStopped()).toBe(false);
    });

    test('defeat shows what the bandits did', () => {
        const { update } = showEvent('bandit raid', 1);
        clickButton('Fight them off');
        update();
        click('Move in (melee)');
        while (screen.queryByText('Hold the line')) click('Hold the line');
        expect(screen.getByText('💀 Defeat')).toBeTruthy();
        expect(screen.getByText(/civilians killed/)).toBeTruthy();
        expect(screen.getByText('📦 All goods and weapons looted')).toBeTruthy();
    });

    test('the casualties of the report are numbers with tooltips', () => {
        jest.spyOn(Math, 'random').mockReturnValue(0.01);
        const { event, update } = showEvent('bandit raid', 12);
        clickButton('Fight them off');
        update();
        click('Move in (melee)');
        while (screen.queryByText('Hold the line')) click('Hold the line');
        const { killed, injured, casualties } = event.occurrence.battle;
        expect(killed.currentValue + injured.currentValue).toBe(casualties.currentValue);
        expect(screen.getByText(/killed$/).textContent).toBe(`⚰ ${killed.currentValue} killed`);
        expect(screen.getByText(/injured \(will recover\)/).textContent).toBe(`🩹 ${injured.currentValue} injured (will recover)`);
    });
});

describe('the choices of a raid that are not possible now are shown, but can not be clicked', () => {
    test.each([
        ['without soldiers, fighting', 0, 100, 'Fight them off'],
        ['without the gold, paying tribute', 5, 10, 'Pay tribute (costs 48 gold)'],
    ])('%s', (_, soldiers, gold, choiceName) => {
        const { event } = showEvent('bandit raid', soldiers, gold);
        const button = screen.getByRole('button', { name: choiceName });
        expect(button.disabled).toBe(true);
        fireClick.click(button);
        expect(event.appliedChoice).toBe(null);
        expect(screen.getByRole('button', { name: /Do nothing/ }).disabled).toBe(false);
    });
});
