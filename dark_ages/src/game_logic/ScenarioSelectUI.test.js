/**
 * ScenarioSelectUI.test.js
 *
 * What the player chooses on the first screen is what the game starts with.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import Game from './game';
import { DIFFICULTY_PRESETS, SCENARIOS, TERRAIN_OPTIONS } from './scenarios';
import ScenarioSelectUI from './ScenarioSelectUI';
import { Farm, Housing, HuntingCabin } from './settlement/building';
import { Research } from './settlement/research';
import { setUpEnvironment, withSeededRandom } from './settlement/resourceTestHelpers';

setUpEnvironment();

/** The screen, with begin() to see what the game would get */
function open() {
    const onStart = jest.fn();
    render(<ScenarioSelectUI onStart={onStart} />);
    return () => {
        fireEvent.click(screen.getByText('Begin'));
        return onStart.mock.calls[onStart.mock.calls.length - 1][0];
    };
}
const click = text => fireEvent.click(screen.getByText(text));
const getRow = label => screen.getAllByText(label).map(element => element.parentElement.parentElement).find(row => row.querySelector('input[type=range]'));
const slide = (label, value) => fireEvent.change(getRow(label).querySelector('input'), { target: { value } });

describe('New Game', () => {
    const toDifficulty = ({ id, label, description, ...fields }) => fields;

    test('starts with the intended difficulty without choosing anything', () => {
        expect(open()()).toEqual(SCENARIOS.newGame);
    });

    test('each preset sets all of its fields, and choosing another undoes them', () => {
        const begin = open();
        click('Easy');
        expect(begin()).toEqual({ ...SCENARIOS.newGame, ...toDifficulty(DIFFICULTY_PRESETS.easy) });
        click('Intended');
        expect(begin()).toEqual(SCENARIOS.newGame);
    });

    test('the terrain is independent of the difficulty', () => {
        const begin = open();
        TERRAIN_OPTIONS.forEach(({ id, label }) => {
            click(label);
            expect(begin()).toEqual({ ...SCENARIOS.newGame, playerTerrain: id });
        });
        const { playerTerrain } = begin();
        click('Easy');
        expect(begin().playerTerrain).toBe(playerTerrain);
        click('Advanced difficulty options');
        expect(screen.queryByText('custom')).toBeNull();
    });

    test('a slider changes only its own field, and the difficulty is then called custom', () => {
        const begin = open();
        click('Advanced difficulty options');
        slide('Starting gold', 20);
        expect(screen.getByText('20 gold')).toBeInTheDocument();
        expect(screen.getByText('custom')).toBeInTheDocument();
        expect(begin()).toEqual({ ...SCENARIOS.newGame, startingTreasury: 20 });
        click('Intended');
        expect(screen.queryByText('custom')).toBeNull();
        expect(begin()).toEqual(SCENARIOS.newGame);
    });
});

describe('Custom Scenario', () => {
    const openCustom = () => {
        const begin = open();
        click('Custom Scenario');
        return begin;
    };
    const getGameFields = ({ id, name, description, ...fields }) => fields;

    test('without changes it is the preset', () => {
        const begin = openCustom();
        const { startingLabourTime, battleCasualtyDeathRate, playerTerrain, ...fields } = begin();
        expect(getGameFields(fields)).toEqual(getGameFields(SCENARIOS.testScenario));
        // The preset leaves these to the game, which then uses the same
        expect({ startingLabourTime, battleCasualtyDeathRate, playerTerrain }).toEqual({ startingLabourTime: 500, battleCasualtyDeathRate: 0.4, playerTerrain: 'Marshlands' });
        click('Bandit Raid Playtest');
        expect(begin()).toMatchObject(getGameFields(SCENARIOS.banditRaid));
    });

    test('what is chosen in each section reaches the game, and can be undone', () => {
        const begin = openCustom();
        const before = begin();
        click('Buildings');
        click(Housing.brickHouses); // Before opening the research, where there is one with the same name
        ['Research', 'Army', 'Starting Resources', 'Force Events on Day 1', 'Difficulty Modifiers'].forEach(click);
        const choose = () => {
            click(Research.tree.mining[0].name);
            fireEvent.click(screen.getByLabelText('Blizzard'));
        };
        choose();
        slide('Farm', 4);
        slide('Iron', 40);
        slide('iron spears', 3);
        slide('Legitimacy bonus', 0.2);
        const after = begin();
        expect(after).toEqual({
            ...before,
            preResearched: [...before.preResearched, Research.tree.mining[0].name],
            forceEventsOnDayOne: ['Blizzard'],
            startingBuildingSizes: { ...before.startingBuildingSizes, [Farm.name]: 4 },
            startingBuildingUpgrades: { ...before.startingBuildingUpgrades, [Housing.name]: 1 },
            startingResources: { ...before.startingResources, iron: 40 },
            startingArmy: { ...before.startingArmy, 'iron spears': 3 },
            legitimacyBonus: 0.2,
        });
        choose();
        expect(begin()).toMatchObject({ preResearched: before.preResearched, forceEventsOnDayOne: [] });
        click('Test Scenario');
        expect(begin()).toEqual(before);

        withSeededRandom(1, () => new Game({ ...after, playerTraits: {} }));
        expect(console.warn).not.toHaveBeenCalled(); // The game knows all of it
    });

    /** The size that each building has in the game, next to what the screen says */
    function compareSizes(change) {
        const begin = openCustom();
        click('Buildings');
        change();
        const config = begin();
        const [settlement] = withSeededRandom(1, () => new Game(config)).settlements;
        return settlement.getBuildings().filter(({ name }) => !['peat bog', 'bog iron pit'].includes(name)).map(({ name, size }) => {
            const row = [...document.querySelectorAll('p')].find(label => label.textContent.toLowerCase() === name.toLowerCase());
            return row && [name, row.parentElement.textContent.slice(name.length), size.currentValue === 0 ? 'None' : `Size ${size.currentValue}`];
        }).filter(Boolean);
    }
    const expectSame = sizes => {
        expect(sizes.length).toBeGreaterThan(10);
        sizes.forEach(([name, shown, real]) => expect([name, shown]).toEqual([name, real]));
    };

    test('buildings that the preset does not mention have the size that is shown', () => {
        // Such as the library, which a new village has
        expectSame(compareSizes(() => {}));
    });

    test('buildings have the size that is shown, once it is chosen', () => {
        expectSame(compareSizes(() => ['Library', 'Hunting Cabin'].forEach(label => [1, 0, 2].forEach(size => slide(label, size)))));
    });

    test('the size of a building cannot be more than the game allows, which depends on the terrain', () => {
        const maxCabin = () => Number(getRow('Hunting Cabin').querySelector('input').max);
        const toMax = () => ['Library', 'Hunting Cabin'].forEach(label => slide(label, getRow(label).querySelector('input').max));
        expectSame(compareSizes(toMax));
        expect(maxCabin()).toBe(HuntingCabin.maxSize);
        cleanup();
        expectSame(compareSizes(() => { click('Woodlands'); toMax(); }));
        expect(maxCabin()).toBe(HuntingCabin.maxSize + 3);
        cleanup();
        // Chosen in the woodlands, and then another terrain
        expectSame(compareSizes(() => { click('Woodlands'); toMax(); click('Farmlands'); }));
        expect(maxCabin()).toBe(HuntingCabin.maxSize);
    });
});
