/** The progress measures of play tests (measure.js): GDP by hand for one day, and the replay of a small game file. */
import { createGameFile, Session } from '../cli/session';
import { ProgressMeasurer, formatResults, measureDay, measureGameFile } from './measureGame';
import { prepareMove } from './moves';

// jsdom doesn't have these, and variable.js uses them
global.URL.createObjectURL = () => 'blob:mock';
global.URL.revokeObjectURL = () => {};

beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

const START = [
    { day: 0, move: { type: 'readMessage' } },
    { day: 0, move: { type: 'choosePreset', preset: 'The Scholar' } },
];

test('GDP of a day: the value of what the farm and the kiln make, minus the wood that the kiln burns, at ideal prices', () => {
    const session = new Session({ ...createGameFile({ seed: 5, terrain: 'Woodlands' }), checks: false });
    const { game } = session;
    const settlement = game.settlements[0];
    const act = move => session.inGame(prepareMove(game, move).run);
    START.forEach(({ move }) => act(move));
    // Only the farm and the kiln make goods with a price (the construction site and library make none)
    ['hunting cabin', "lumberjack's hut"].forEach(building => act({ type: 'removeWorkers', building, amount: 10 }));
    const farm = settlement.getBuildingById('farm');
    const hunting = settlement.getBuildingById('hunting cabin');
    const lumberjacks = settlement.getBuildingById("lumberjack's hut");
    const kiln = settlement.getBuildingById('charcoal kiln');
    expect(hunting.totalProduction.currentValue).toBe(0);
    expect(lumberjacks.totalProduction.currentValue).toBe(0);
    expect(kiln.minPropDemandSatisfied.currentValue).toBe(1); // There is wood enough

    const price = name => settlement.market.marketResources.find(({ resource }) => resource.name === name).idealPrice;
    const food = farm.totalProduction.currentValue;
    const coal = kiln.totalProduction.currentValue;
    // "Need ... of wood per worker", as the kiln's card says
    const wood = kiln.getInputsPerWorker()[0].amount * kiln.filledJobs.currentValue;
    expect(food).toBeGreaterThan(0);
    expect(coal).toBeGreaterThan(0);
    expect(wood).toBeGreaterThan(0);
    const expected = food * price('food') + coal * price('coal') - wood * price('wood');
    const day = measureDay(settlement);
    expect(day.gdp).toBeCloseTo(expected, 6);
    expect(Object.keys(day.used)).toEqual(['wood']);
    expect(day.used.wood).toBeCloseTo(wood, 6);

    // The measurer reads the same flows as they are banked at the end of the day
    const measurer = new ProgressMeasurer(game, { every: 1 });
    session.tickUntil(1);
    measurer.afterTick();
    expect(measurer.days[0].gdp).toBeCloseTo(expected, 6);
    expect(measurer.checkpoints[0]).toMatchObject({ day: 1, researchEarned: 0, lost: false });
    expect(measurer.checkpoints[0].gdpTotal).toBeCloseTo(expected, 6);
    measurer.detach();
    session.close();
});

test('a game file is measured at the same days, with the research bought, and as far as it goes if the replay fails', () => {
    const file = createGameFile({ seed: 5, terrain: 'Woodlands' });
    file.steps = [
        ...START,
        { day: 0, move: { type: 'removeWorkers', building: 'farm', amount: 2 } },
        { day: 0, move: { type: 'addWorkers', building: 'library', amount: 2 } },
        { day: 0, move: { type: 'research', name: 'Wooden Huts' } },
        { day: 3, move: { type: 'research', name: 'Larger Plough' } },
    ];
    file.day = 5;
    const result = measureGameFile(file, { every: 2, name: 'small' });
    expect(result.error).toBe(null);
    expect(result.checkpoints.map(({ day, isEnd }) => [day, isEnd])).toEqual([[2, false], [4, false], [5, true]]);
    expect(result.researchBought).toEqual([{ name: 'Wooden Huts', day: 0 }, { name: 'Larger Plough', day: 3 }]);
    expect(result.checkpoints[1].researchBought).toHaveLength(2);
    const [first, second] = result.checkpoints;
    expect(second.gdpTotal).toBeGreaterThan(first.gdpTotal);
    expect(first.researchEarned).toBeGreaterThan(0);
    expect(formatResults([result, { ...result, name: 'again' }])).toMatch(/Day 2:\n.*\nsmall .*\(1\)/);

    file.steps.push({ day: 6, move: { type: 'build', building: 'castle' } });
    file.day = 7;
    const broken = measureGameFile(file, { every: 2 });
    expect(broken.error).toMatch(/stopped on day 6: move 7/);
    expect(broken.checkpoints.map(({ day }) => day)).toEqual([2, 4, 6]);
});
