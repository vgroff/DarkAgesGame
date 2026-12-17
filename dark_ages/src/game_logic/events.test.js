/**
 * events.test.js
 *
 * Plays events on a real game, without waiting for the dice: events are fired by hand with fireEvent(),
 * and everything else is banned.
 */

import Game from './game';
import { Farm, IronMine } from './settlement/building';
import { Resources } from './settlement/resource';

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

const TEST_SCENARIO = {
    id: 'eventsUnitTest', startingPopulation: 60, startingTreasury: 100, skipTraitSelection: true,
    legitimacyBonus: 2, // So that nobody rebels
    eventBanUntilDay: 1e9,
};

function makeGame(scenario = {}) {
    return new Game({ ...TEST_SCENARIO, ...scenario });
}

const getEvent = (game, name) => game.settlements[0].settlementEvents.find(event => event.name === name);
const getStorage = (settlement, resource) => settlement.resourceStorages.find(storage => storage.resource === resource);
const hasModifier = (variable, name) => variable.modifiers.some(modifier => modifier.name.includes(name));

/** What Event.triggerChecks() does once the dice decide that the event should happen. */
function fireEvent(game, name) {
    const event = getEvent(game, name);
    event.lastTriggered = game.gameClock.currentValue;
    event.fire();
    if (event.forcePause) game.gameClock.forceStopTimer("Event: " + name);
    return event;
}

function choose(event, choiceName) {
    event.applyChoice(event.getEventChoices().find(choice => choice.name.startsWith(choiceName)));
}

function tick(game, days) {
    for (let i = 0; i < days; i++) game.gameClock.forceTick();
}

describe('HarvestEvent', () => {
    test('affects both settlements, and changes every year', () => {
        const game = makeGame();
        const getWeather = settlement => settlement.getBuildingByName(Farm.name).productivity.modifiers
            .filter(modifier => modifier.name.includes('effect of weather')).map(modifier => modifier.variable.currentValue);

        const rolls = [[0.01, 1.15], [0.69, 1], [0.99, 0.9], [0.71, 0.75]]; // [Math.random(), farm productivity]
        for (const [roll, expected] of rolls) {
            jest.spyOn(Math, 'random').mockReturnValue(roll);
            tick(game, 12);
            for (const settlement of game.settlements) {
                expect(getWeather(settlement)).toHaveLength(1);
                expect(getWeather(settlement)[0]).toBeCloseTo(expected);
                // Scarce food is expensive
                expect(settlement.localPriceModifiers[Resources.food.name].currentValue).toBeCloseTo(1/expected);
            }
        }
    });
});

describe('effects that outlast their event', () => {
    test('court intrigue is over after a day, but the productivity effect fades over 20 years', () => {
        const game = makeGame();
        const { generalProductivity, localLegitimacy } = game.settlements[0];
        const event = fireEvent(game, 'court intrigue');
        choose(event, 'Do nothing');
        tick(game, 1);
        expect(event.isActive()).toBe(false);
        tick(game, 12*5 - 2);
        expect(hasModifier(localLegitimacy, 'plotting nobles')).toBe(true);
        tick(game, 1);
        expect(hasModifier(localLegitimacy, 'plotting nobles')).toBe(false);
        tick(game, 12*15 - 1);
        expect(hasModifier(generalProductivity, 'nobles acquired more power')).toBe(true);
        tick(game, 1);
        expect(hasModifier(generalProductivity, 'nobles acquired more power')).toBe(false);
    });

    test('firing again adds a second effect, which ends separately', () => {
        const game = makeGame();
        const count = () => game.settlements[0].localLegitimacy.modifiers.filter(m => m.name.includes('plotting nobles')).length;
        choose(fireEvent(game, 'court intrigue'), 'Do nothing');
        tick(game, 24);
        choose(fireEvent(game, 'court intrigue'), 'Do nothing');
        expect(count()).toBe(2);
        tick(game, 36);
        expect(count()).toBe(1);
        tick(game, 24);
        expect(count()).toBe(0);
    });

    test('a warm spell ends completely, together with its happiness bonus', () => {
        const game = makeGame();
        const { happiness, popDemands } = game.settlements[0];
        const event = fireEvent(game, 'warm spell');
        expect(hasModifier(happiness, 'warm spell')).toBe(true);
        tick(game, event.eventDuration.currentValue);
        expect(event.isActive()).toBe(false);
        expect(hasModifier(happiness, 'warm spell')).toBe(false);
        expect(hasModifier(popDemands.coal.idealAmount, 'warm spell')).toBe(false);
    });

    test('pestilence stops hurting health when it ends', () => {
        const game = makeGame();
        const { health } = game.settlements[0];
        const event = fireEvent(game, 'pestilence');
        choose(event, 'Quarantine the sick');
        const duration = Math.ceil(event.eventDuration.currentValue);
        tick(game, duration - 1);
        expect(hasModifier(health, 'pestilence')).toBe(true);
        tick(game, 1);
        expect(event.isActive()).toBe(false);
        expect(hasModifier(health, 'pestilence')).toBe(false);
    });

    test('pending effects survive a rebellion without errors', () => {
        const game = makeGame();
        const settlement = game.settlements[0];
        choose(fireEvent(game, 'court intrigue'), 'Do nothing');
        tick(game, 2);
        settlement.rebel();
        game.gameClock.forceStops = []; // Game over
        tick(game, 12*20);
        expect(hasModifier(settlement.localLegitimacy, 'plotting nobles')).toBe(false);
        expect(hasModifier(settlement.generalProductivity, 'nobles acquired more power')).toBe(false);
    });
});

test('the outcome of a choice is rolled once, not again when the event ends', () => {
    const game = makeGame();
    const event = fireEvent(game, 'court intrigue');
    const random = jest.spyOn(Math, 'random').mockReturnValue(0); // Major success
    choose(event, 'Negotiate with them');
    const effects = event.appliedChoice.getEffects();
    random.mockReturnValue(0.99); // Would be a failure
    expect(event.appliedChoice.getEffects()).toEqual(effects);
    expect(event.appliedChoice.getText()).toContain('Rolled major success');
    tick(game, 1);
    expect(event.isActive()).toBe(false);
    expect(hasModifier(game.settlements[0].localLegitimacy, 'consolidated power')).toBe(true);
});

describe('tribute to bandits', () => {
    test.each([[100, 100 - 48, 0], [10, 10 - 48, 1]])('with %i gold leaves %i', (gold, goldAfter, bankrupt) => {
        const game = makeGame({ startingTreasury: gold });
        choose(fireEvent(game, 'bandit raid'), 'Pay tribute (costs 48 gold)');
        expect(game.treasury.baseValue).toBe(goldAfter);
        expect(game.bankrupt.currentValue).toBe(bankrupt);
    });
});

describe('MineShaftCollapse', () => {
    function makeGameWithMine(size, workers) {
        const game = makeGame();
        const mine = game.settlements[0].getBuildingByName(IronMine.name);
        mine.forceNewSize(size);
        mine.setNewFilledJobs(workers);
        return { game, mine };
    }

    test('the number of destroyed shafts depends on the size of the mine, not of the farm', () => {
        const { game, mine } = makeGameWithMine(10, 0);
        choose(fireEvent(game, 'iron mine shaft collapse'), 'Destroy the dangerous shafts');
        expect(mine.size.currentValue).toBe(6); // 30% rounded up
    });

    test('never destroys more shafts than there are', () => {
        const { game, mine } = makeGameWithMine(1, 0);
        const event = fireEvent(game, 'iron mine shaft collapse');
        expect(event.getEventChoices()[0].getText()).toContain('Change size of iron mine by -1');
        choose(event, 'Destroy the dangerous shafts');
        expect(mine.size.currentValue).toBe(0);
    });

    test.each([[0, 0], [1, 1], [20, 3]])('with %i workers, %i die', (workers, deaths) => {
        const { game, mine } = makeGameWithMine(10, workers);
        expect(mine.filledJobs.currentValue).toBe(workers);
        const { populationSizeInternal, happiness } = game.settlements[0];
        const before = populationSizeInternal.baseValue;
        fireEvent(game, 'iron mine shaft collapse');
        expect(before - populationSizeInternal.baseValue).toBeCloseTo(deaths);
        expect(hasModifier(happiness, 'grieving death')).toBe(deaths > 0);
    });
});

test.each([[4, 1], [10, 3], [20, 5]])('crop blight: with %i fields, %i are destroyed to limit the damage', (size, destroyed) => {
    const game = makeGame();
    const farm = game.settlements[0].getBuildingByName(Farm.name);
    farm.forceNewSize(size);
    choose(fireEvent(game, 'crop blight'), 'Destroy some fields');
    expect(farm.size.currentValue).toBe(size - destroyed);
});
