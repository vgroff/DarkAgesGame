/**
 * rationing.test.js
 *
 * What people get out of food, coal, beer etc.: first the effects by themselves, then in a real settlement.
 * How a shortage is shared out is in resource.test.js.
 */

import { addition } from '../variable/modifier';
import { Variable } from '../variable/variable';
import { Farm } from './building';
import { makeVillage, nextDay, setUpEnvironment, setValue } from './resourceTestHelpers';
import { usePriority } from './allocation';
import { applyRationingModifiers, getBasePopDemands } from './rationing';
import { Resources } from './resource';

setUpEnvironment();

const TARGETS = ['health', 'happiness', 'productivity', 'tradeFactor'];
const DEMANDS = Object.keys(getBasePopDemands());

/** The effects of one good on somebody who is at 1 without it. `get(amount)`: the values when they receive this amount. */
function makeConsumer(key) {
    const demand = getBasePopDemands()[key];
    const ration = new Variable({ name: 'ration', startingValue: 0 });
    const variables = Object.fromEntries(TARGETS.map(name => [name, new Variable({ name, startingValue: 1 })]));
    applyRationingModifiers(ration, demand, variables.health, variables.happiness, variables.productivity, variables.tradeFactor);
    return {
        demand,
        get: amount => {
            setValue(ration, amount);
            return Object.fromEntries(TARGETS.map(name => [name, variables[name].currentValue]));
        },
    };
}
const getFull = key => makeConsumer(key).get(1);
const steps = [...Array(11).keys()].map(i => i / 10);

describe('The effects of each good', () => {
    test.each(DEMANDS)('%s: the more the better, besides that beer is unhealthy', key => {
        const { get } = makeConsumer(key);
        TARGETS.forEach(target => {
            const sign = key === 'beer' && target === 'health' ? -1 : 1;
            const values = steps.map(amount => sign * get(amount)[target]);
            values.forEach(value => expect(Math.abs(value)).toBeLessThan(3)); // Not infinite either
            values.slice(1).forEach((value, i) => expect(value).toBeGreaterThanOrEqual(values[i]));
        });
    });

    test.each(DEMANDS)('%s: a full ration never hurts, and nothing at all only does if people need it to live', key => {
        const { get } = makeConsumer(key);
        const isNeeded = ['food', 'coal'].includes(key);
        const [nothing, full] = [get(0), get(1)];
        TARGETS.filter(target => !(key === 'beer' && target === 'health')).forEach(target => {
            expect(full[target]).toBeGreaterThanOrEqual(1);
            if (!isNeeded) {
                expect(nothing[target]).toBe(1);
            }
        });
        if (isNeeded) {
            expect(nothing.health).toBeLessThan(0.5);
        }
    });

    test('every good does something, except for the simplest huts', () => {
        const useless = DEMANDS.filter(key => {
            const { get } = makeConsumer(key);
            return JSON.stringify(get(0)) === JSON.stringify(get(1));
        });
        expect(useless).toEqual(['mudHuts']);
    });

    test.each([
        ['happiness', ['mudHuts', 'woodenHuts', 'brickHouses']],
        ['productivity', ['dirtPathAccess', 'gravelPathAccess', 'brickRoadAccess']],
        ['tradeFactor', ['dirtPathAccess', 'gravelPathAccess', 'brickRoadAccess']],
        ['productivity', ['stoneTools', 'ironTools', 'steelTools']],
    ])('each upgrade gives more %s: %s', (target, keys) => {
        const values = keys.map(key => getFull(key)[target]);
        values.slice(1).forEach((value, i) => expect(value).toBeGreaterThan(values[i]));
    });

    test.each(['food', 'coal'])('%s: what counts is the part of the need that is met, as needs change with the season', key => {
        const { demand, get } = makeConsumer(key);
        const [half, full] = [get(0.5), get(1)];
        setValue(demand.idealAmount, 2);
        expect(get(2)).toEqual(full);
        expect(get(1)).toEqual(half);
        expect(get(1).health).toBeLessThan(full.health);
        setValue(demand.idealAmount, 1);
        expect(get(1)).toEqual(full);
    });

    test('the need of one settlement is not that of another', () => {
        const [first, second] = [getBasePopDemands(), getBasePopDemands()];
        setValue(first.coal.idealAmount, 5);
        expect(second.coal.idealAmount.currentValue).toBe(1);
    });

    test('an effect on something unknown, or without its numbers, is an error', () => {
        const apply = effect => () => applyRationingModifiers(new Variable({}), { resource: Resources.food, idealAmount: new Variable({ startingValue: 1 }), effects: [effect] }, new Variable({}), new Variable({}));
        const coefficient = new Variable({ startingValue: 1 });
        expect(apply({ type: addition, on: 'magic', coefficient, exponent: coefficient })).toThrow();
        expect(apply({ type: addition, on: 'health', coefficient })).toThrow();
    });
});

describe('Tools don\'t stack (question 81)', () => {
    /** Productivity of somebody at 1, with these rations of stone, iron and steel tools */
    function productivityWith(rations) {
        const demands = getBasePopDemands();
        const productivity = new Variable({ name: 'productivity', startingValue: 1 });
        const bestOf = {};
        ['stoneTools', 'ironTools', 'steelTools'].forEach((key, i) => {
            const ration = new Variable({ name: 'ration', startingValue: rations[i] });
            applyRationingModifiers(ration, demands[key], new Variable({}), new Variable({}), productivity, new Variable({}), bestOf);
        });
        return productivity;
    }
    const alone = (key, ration) => makeConsumer(key).get(ration).productivity - 1;

    test('only the kind of tools that gives the most counts, in one line of the tooltip', () => {
        expect(productivityWith([1, 0, 0]).currentValue).toBeCloseTo(1 + alone('stoneTools', 1));
        expect(productivityWith([1, 1, 0]).currentValue).toBeCloseTo(1 + alone('ironTools', 1));
        expect(productivityWith([1, 1, 1]).currentValue).toBeCloseTo(1 + alone('steelTools', 1));
        // A few iron tools are worth less than all stone tools
        expect(alone('ironTools', 0.3)).toBeLessThan(alone('stoneTools', 1));
        expect(productivityWith([1, 0.3, 0]).currentValue).toBeCloseTo(1 + alone('stoneTools', 1));
        const lines = productivityWith([1, 1, 0]).modifiers.map(({ variable }) => variable.name);
        expect(lines).toEqual(['Productivity from tools (only the best kind counts)']);
    });
});

describe('Roads don\'t stack either (question 88)', () => {
    const ROADS = ['dirtPathAccess', 'gravelPathAccess', 'brickRoadAccess'];
    /** Productivity and trade factor of somebody at 1, with these rations of dirt, gravel and brick road access */
    function with_(rations) {
        const demands = getBasePopDemands();
        const productivity = new Variable({ name: 'productivity', startingValue: 1 });
        const tradeFactor = new Variable({ name: 'trade factor', startingValue: 1 });
        const bestOf = {};
        ROADS.forEach((key, i) => {
            const ration = new Variable({ name: 'ration', startingValue: rations[i] });
            applyRationingModifiers(ration, demands[key], new Variable({}), new Variable({}), productivity, tradeFactor, bestOf);
        });
        return { productivity, tradeFactor };
    }
    const alone = (key, ration) => makeConsumer(key).get(ration).productivity - 1;

    test('only the road that gives the most productivity counts, in one line of the tooltip', () => {
        expect(with_([1, 0, 0]).productivity.currentValue).toBeCloseTo(1 + alone('dirtPathAccess', 1));
        expect(with_([1, 1, 0]).productivity.currentValue).toBeCloseTo(1 + alone('gravelPathAccess', 1));
        expect(with_([1, 1, 1]).productivity.currentValue).toBeCloseTo(1 + alone('brickRoadAccess', 1));
        // A little gravel is worth less than dirt paths everywhere
        expect(alone('gravelPathAccess', 0.2)).toBeLessThan(alone('dirtPathAccess', 1));
        expect(with_([1, 0.2, 0]).productivity.currentValue).toBeCloseTo(1 + alone('dirtPathAccess', 1));
        const lines = with_([1, 1, 0]).productivity.modifiers.map(({ variable }) => variable.name);
        expect(lines).toEqual(['Productivity from roads (only the best kind counts)']);
    });

    test('the trade factor of roads still adds up: only productivity was decided', () => {
        const trade = key => makeConsumer(key).get(1).tradeFactor - 1;
        expect(with_([1, 1, 0]).tradeFactor.currentValue).toBeCloseTo(1 + trade('dirtPathAccess') + trade('gravelPathAccess'));
    });

    test('tools and roads are counted apart', () => {
        const demands = getBasePopDemands();
        const productivity = new Variable({ name: 'productivity', startingValue: 1 });
        const bestOf = {};
        ['stoneTools', 'dirtPathAccess'].forEach(key => applyRationingModifiers(new Variable({ startingValue: 1 }), demands[key], new Variable({}), new Variable({}), productivity, new Variable({}), bestOf));
        expect(productivity.currentValue).toBeCloseTo(1 + alone('stoneTools', 1) + alone('dirtPathAccess', 1));
    });
});

describe('In a settlement', () => {
    const makeRations = () => {
        const village = makeVillage({ population: 40, stock: { food: 400, coal: 150 }, freezePopulation: true });
        const { settlement } = village;
        const find = (list, resource) => list[settlement.rationResources.indexOf(resource)];
        return {
            ...village,
            wanted: resource => find(settlement.rationsDemanded, resource),
            received: resource => find(settlement.rationsAchieved, resource),
            /** What people take from the storage each day */
            eaten: resource => village.storage(resource).demands.find(({ user }) => user.priority === usePriority.citizens).taken.currentValue,
        };
    };

    test('only food, coal, beer and herbs can be rationed', () => {
        const { settlement } = makeRations();
        expect(settlement.rationResources).toEqual([Resources.food, Resources.coal, Resources.beer, Resources.medicinalHerbs]);
    });

    test('a smaller ration saves food but makes people less happy, healthy and productive, until it is put back', () => {
        const { settlement, wanted, received, eaten, storage, building } = makeRations();
        const getState = () => [
            received(Resources.food), settlement.happiness, settlement.health, settlement.support, settlement.generalProductivity, building(Farm).productivity,
        ].map(variable => variable.currentValue);
        const [before, eatenBefore, expectedFood] = [getState(), eaten(Resources.food), storage(Resources.food).amount.currentValue];
        setValue(wanted(Resources.food), 0.5);
        getState().forEach((value, i) => expect(value).toBeLessThan(before[i]));
        expect(received(Resources.food).currentValue).toBe(0.5);
        expect(eaten(Resources.food)).toBeCloseTo(eatenBefore / 2);
        expect(storage(Resources.food).amount.currentValue).toBeGreaterThan(expectedFood);
        setValue(wanted(Resources.food), 1);
        expect(getState()).toEqual(before);
    });

    test('a ration stays between nothing and everything that people need', () => {
        const { settlement, wanted } = makeRations();
        const food = wanted(Resources.food);
        settlement.addToDesiredRation(food, 5);
        expect(food.currentValue).toBe(1);
        settlement.addToDesiredRation(food, -0.1);
        expect(food.currentValue).toBeCloseTo(0.9);
        settlement.addToDesiredRation(food, -5);
        expect(food.currentValue).toBe(0);
    });

    test('a ration is per person', () => {
        const { settlement, eaten } = makeRations();
        const perPerson = eaten(Resources.food) / settlement.populationSizeExternal.currentValue;
        setValue(settlement.populationSizeInternal, 20.5);
        expect(settlement.populationSizeExternal.currentValue).toBe(20);
        expect(eaten(Resources.food)).toBeCloseTo(20 * perPerson);
    });

    test('people need most coal in winter and least in summer, and the same again a year later', () => {
        const village = makeRations();
        const { settlement, game } = village;
        const needs = {};
        for (let day = 0; day < 24; day++) {
            const { season } = game.gameClock.translatedTime;
            needs[season] = [...(needs[season] || []), settlement.popDemands.coal.idealAmount.currentValue];
            expect(settlement.popDemands.food.idealAmount.currentValue).toBe(1);
            nextDay(village);
        }
        Object.values(needs).forEach(amounts => expect(new Set(amounts).size).toBe(1));
        expect(needs.winter[0]).toBeGreaterThan(needs.autumn[0]);
        expect(needs.spring[0]).toBe(needs.autumn[0]);
        expect(needs.summer[0]).toBeLessThan(needs.spring[0]);
    });

    test('more roads make a settlement more productive, up to enough for everyone', () => {
        const { settlement, building } = makeRations();
        const roads = building({ name: 'Roads' });
        const getValues = size => {
            roads.forceNewSize(size);
            return [settlement.tradeFactor.currentValue, settlement.generalProductivity.currentValue];
        };
        const [none, some, enough, tooMuch] = [0, 1, 2, 5].map(getValues); // 20 people per size
        expect(none[0]).toBe(0);
        some.forEach((value, i) => expect(value).toBeGreaterThan(none[i]));
        enough.forEach((value, i) => expect(value).toBeGreaterThan(some[i]));
        expect(tooMuch).toEqual(enough);
    });
});
