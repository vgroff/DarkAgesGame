/** Looking up Variables by path, showing them as text, and playing games again. */
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { CumulatorComponent, TrendingVariableComponent, VariableComponent } from '../game_logic/UIUtils';
import { Settlement } from '../game_logic/settlement/settlement';
import { createGame, createSetup, playGame, RandomPlayer, ReplayPlayer, shortenSteps } from './randomPlayer';
import { withSeededRandom } from './seededRandom';
import { elementToText, inspectVariable, readTooltip } from './tooltip';
import { findVariable, listVariables, listVisibleVariables, searchPaths } from './variablePaths';
import { listMoves, prepareMove } from './moves';
import { GameChecker } from './gameChecker';
import { CoalMine, Housing } from '../game_logic/settlement/building';
import { Mountains } from '../game_logic/settlement/terrain';

beforeAll(() => {
    global.URL.createObjectURL = () => 'blob:mock';
    global.URL.revokeObjectURL = () => {};
});
beforeEach(() => { jest.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); });

const setup = { scenario: 'testScenario', changes: { legitimacyBonus: 2, eventBanUntilDay: 1e6 }, extraResources: {}, gameSeed: 1 };
const makeGame = () => withSeededRandom(1, () => {
    const game = createGame(setup);
    game.gameClock.forceTick();
    game.gameClock.forceTick();
    return game;
});

describe('paths', () => {
    test('each of the two coal mines of the Mountains has its own moves and paths', () => withSeededRandom(1, () => {
        const game = createGame({ scenario: 'testScenario', changes: { playerTerrain: 'Mountains', eventBanUntilDay: 1e6 }, extraResources: {} });
        const [settlement] = game.settlements;
        const [normal, ofTheTerrain] = settlement.getBuildings().filter(({ name }) => name === CoalMine.name);
        normal.unlocked = true;
        expect(listMoves(game, 'build').map(({ building }) => building)).toEqual(expect.arrayContaining([CoalMine.name, Mountains.coalMineId]));
        const sizes = () => [normal, ofTheTerrain].map(({ size }) => size.currentValue);
        const before = sizes();
        prepareMove(game, { type: 'demolish', building: Mountains.coalMineId }).run();
        expect(sizes()).toEqual([before[0], before[1] - 1]);
        expect(findVariable(game, `buildings/${Mountains.coalMineId}/size`).variable).toBe(ofTheTerrain.size);
        expect(findVariable(game, 'buildings/coal mine/size').variable).toBe(normal.size);
        const checker = new GameChecker(game, { checkScreens: false });
        expect(checker.checkNow().filter(({ check }) => check === 'building')).toEqual([]);
        checker.detach();
    }));
    test('find Variables, whatever the capitals', () => {
        const game = makeGame();
        const [settlement] = game.settlements;
        expect(findVariable(game, 'happiness').variable).toBe(settlement.happiness);
        expect(findVariable(game, 'Buildings/Farm/Productivity').variable).toBe(settlement.getBuildingByName('farm').productivity);
        expect(findVariable(game, 'treasury').variable).toBe(game.treasury);
        expect(findVariable(game, 'no/such/thing')).toBe(null);
        expect(searchPaths(game, 'farm prod')).toContain('buildings/farm/productivity');
    });
    test('buildings are listed by the name the player sees, and their id still finds them (play test round 3)', () => {
        const game = makeGame();
        const [settlement] = game.settlements;
        const housing = settlement.getBuildingByName(Housing.name);
        expect([housing.id, housing.displayName]).toEqual(['Mud Huts', 'Wooden Huts']); // The test scenario has the first upgrade
        const paths = listVariables(game).map(({ path }) => path);
        expect(paths).toContain('buildings/wooden huts/size');
        expect(paths.filter(path => path.startsWith('buildings/mud huts/'))).toEqual([]);
        expect(findVariable(game, 'buildings/mud huts/size').variable).toBe(housing.size);
        expect(findVariable(game, 'buildings/Wooden Huts/size').variable).toBe(housing.size);
    });
    test('every listed path finds its own Variable', () => {
        const game = makeGame();
        const entries = listVariables(game);
        expect(entries.length).toBeGreaterThan(300);
        entries.forEach(({ path, variable }) => expect(findVariable(game, path).variable).toBe(variable));
        expect(listVisibleVariables(game).length).toBeGreaterThan(50);
    });
});

describe('text', () => {
    const removeSpace = text => text.replace(/\s/g, '');
    test.each([
        ['happiness', TrendingVariableComponent],
        ['health', TrendingVariableComponent],
        ['resources/food/amount', CumulatorComponent],
        ['treasury', CumulatorComponent],
        ['buildings/farm/productivity', VariableComponent],
        ['army strength', VariableComponent],
    ])('of %s is the same as the tooltip that the browser shows', async (path, Component) => {
        const { variable } = findVariable(makeGame(), path);
        const { container } = render(<Component variable={variable} showOwner={false} />);
        const { text, lines } = readTooltip(variable);
        expect(removeSpace(text)).toBe(removeSpace(container.textContent));
        await act(async () => { fireEvent.mouseOver(container.querySelector('[aria-label], span')); });
        const tooltip = await screen.findByRole('tooltip');
        const pin = '📌'; // A button of the browser's tooltip
        expect(pin + removeSpace(lines.map(line => line.text).join(''))).toBe(removeSpace(tooltip.textContent));
        expect(lines.length).toBeGreaterThan(1);
    });
    test('shows as many layers as asked', () => {
        const { variable } = findVariable(makeGame(), 'happiness');
        const lines = [0, 1, 2].map(depth => inspectVariable(variable, { depth }).split('\n'));
        expect(lines[0].length).toBe(1);
        expect(lines[1][0]).toBe(lines[0][0]);
        expect(lines[1].join()).toMatch(/Happiness from food/);
        expect(lines[2].length).toBeGreaterThan(lines[1].length);
        expect(lines[2].some(line => line.startsWith('        '))).toBe(true);
    });
    test('puts a space where the screen has a gap: between the parts of a flex box, and at a side margin', () => {
        const element = <div>
            <div style={{ display: 'flex', gap: '16px' }}><span>Phase: <b>skirmish</b></span><span>Round: <b>1</b></span></div>
            <span>2 killed</span><span style={{ margin: '0 8px' }}>·</span><span>3 injured</span>
            <span style={{ margin: '4px 0' }}>!</span>
        </div>;
        expect(elementToText(element)).toBe('Phase: skirmish Round: 1\n2 killed · 3 injured!\n');
    });
    test('no tooltip that the player can reach has a line without a name, or the old "scaled by  with" text', () => {
        const game = makeGame();
        const bad = [];
        for (const { path, variable } of listVisibleVariables(game)) {
            const texts = variable.abridgedExplanations.map(explanation => (typeof explanation === 'string' ? explanation : explanation.text) || '');
            const unnamed = variable.abridgedExplanations.filter(({ variable: inner }) => inner && inner.name === 'unnamed variable');
            if (unnamed.length > 0 || texts.some(text => /unnamed|scaled by|\s{2}/.test(text))) bad.push([path, texts]);
        }
        expect(bad).toEqual([]);
        // Also inside the tooltips: the S curves of health and happiness in general productivity (play test round 3)
        expect(inspectVariable(game.settlements[0].generalProductivity, { depth: 3 })).not.toMatch(/unnamed/);
        expect(inspectVariable(findVariable(game, 'population size growth').variable)).toMatch(/Multiplied by 1 \+ 0\.75 × health\^1\.5: 0\.00035 × [\d.]+ -> /);
    });
});

describe('random games', () => {
    test('are the same with the same seed, and when the moves are done again', () => {
        const randomSetup = createSetup(3);
        const play = player => ({ ...playGame({ setup: randomSetup, player, days: 6, checkScreens: false }), maxTime: 0 });
        const first = play(new RandomPlayer(randomSetup));
        expect(first.steps.length).toBeGreaterThan(3);
        expect(play(new RandomPlayer(randomSetup))).toEqual(first);
        expect(play(new ReplayPlayer(first.steps))).toEqual(first);
    }, 30000);
    test('finds the one move that causes a problem', () => {
        jest.spyOn(Settlement.prototype, 'addToDesiredRation').mockImplementation(() => { throw Error('broken button'); });
        const steps = [
            { day: 0, move: { type: 'removeWorkers', building: 'farm', amount: 1 } },
            { day: 0, move: { type: 'build', building: 'farm' } },
            { day: 1, move: { type: 'changeRation', resource: 'food', change: -0.1 } },
            { day: 1, move: { type: 'addWorkers', building: 'farm', amount: 1 } },
        ];
        const { problems } = playGame({ setup, player: new ReplayPlayer(steps), days: 3, checkScreens: false });
        const problem = problems.find(({ check }) => check === 'error');
        expect(shortenSteps({ setup, steps, problem })).toMatchObject({ steps: [steps[2]], isConfirmed: true });
    }, 30000);
});
