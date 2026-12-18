/**
 * bonus.test.js
 *
 * One bonus object can be active on several settlements/characters (e.g. the yearly harvest), so each
 * class is applied to two targets and must be undone on each of them separately.
 */

import Game from '../game';
import { addition, multiplication } from '../variable/modifier';
import * as bonuses from './bonus';
import { BogIronPit, CharcoalKiln, CoalMine, Farm, Housing, HuntingCabin } from './building';
import { Resources } from './resource';

beforeAll(() => {
    global.URL.createObjectURL = () => 'blob:mock';
    global.URL.revokeObjectURL = () => {};
    jest.useFakeTimers();
});
afterAll(() => {
    jest.useRealTimers();
});

let game, settlements, characters, timer;
beforeEach(() => {
    game = new Game();
    game.gameClock.forceStops = [];
    timer = game.gameClock;
    settlements = game.settlements;
    characters = [game.playerCharacter, game.npcCharacter];
    // No surprises from random events
    settlements.forEach(s => s.settlementEvents.forEach(event => { event.bannedUntil = 1e9; }));
});

// Modifiers directly on a Variable, as a list of names. Unlike the value this doesn't suffer from rounding or clamping.
const modifierNames = variable => variable.modifiers.map(modifier => modifier.name);
const building = (settlement, type) => settlement.getBuildingByName(type.name);

// [class, props, the variable it changes]
const REVERSIBLE_SETTLEMENT_BONUSES = [
    ['SimpleSettlementModifier', { variableAccessor: 'tradeFactor', amount: 0.1, type: addition }, s => s.tradeFactor],
    ['GeneralProductivityBonus', { amount: 1.1 }, s => s.generalProductivity],
    ['HealthBonus', { amount: 1.1 }, s => s.health],
    ['CoalDemandBonus', { amount: 1.1 }, s => s.popDemands.coal.idealAmount],
    ['HappinessBonus', { amount: 1.1 }, s => s.happiness],
    ['LocalLegitimacyBonus', { amount: 1.1 }, s => s.localLegitimacy],
    ['SpecificBuildingProductivityBonus', { building: Farm.name, amount: 1.1 }, s => building(s, Farm).productivity],
    ['SpecificBuildingEfficiencyBonus', { building: CharcoalKiln.name, amount: 1.1 }, s => building(s, CharcoalKiln).efficiency],
    ['SpecificBuildingMaxSizeBonus', { building: HuntingCabin.name, amount: 2 }, s => building(s, HuntingCabin).size.max],
];
const CHARACTER_BONUSES = [
    ['SimpleCharacterModifier', { variableAccessor: 'strategy', amount: 0.1, type: addition }, c => c.strategy],
    ['LegitimacyBonus', { amount: 0.1, type: addition }, c => c.legitimacy],
    ['StrategyBonus', { amount: 0.1, type: addition }, c => c.strategy],
    ['DiplomacyBonus', { amount: 0.1, type: addition }, c => c.diplomacy],
    ['AdministrationBonus', { amount: 0.1, type: addition }, c => c.administration],
];
const TEMPORARY_SETTLEMENT_BONUSES = [
    ['TemporaryModifierBonus', { variableAccessor: 'tradeFactor' }, s => s.tradeFactor],
    ['TemporaryHappinessBonus', {}, s => s.happiness],
    ['TemporaryHealthBonus', {}, s => s.health],
    ['TemporaryLocalLegitimacyBonus', {}, s => s.localLegitimacy],
    ['TemporaryGeneralProductivityBonus', {}, s => s.generalProductivity],
];
const TEMPORARY_CHARACTER_BONUSES = [
    ['TemporaryCharacterBonus', { variableAccessor: 'strategy' }, c => c.strategy],
    ['TemporaryLegitimacyBonus', {}, c => c.legitimacy],
];

function testReversible(className, props, getVariable, getTargets) {
    const [first, second] = getTargets();
    const bonus = new bonuses[className]({ name: 'test bonus', ...props });
    const before = [modifierNames(getVariable(first)), modifierNames(getVariable(second))];

    first.activateBonus(bonus);
    second.activateBonus(bonus);
    expect(modifierNames(getVariable(first)).sort()).toEqual([...before[0], 'test bonus'].sort());
    expect(modifierNames(getVariable(second)).sort()).toEqual([...before[1], 'test bonus'].sort());

    first.deactivateBonus(bonus);
    expect(modifierNames(getVariable(first))).toEqual(before[0]);
    expect(modifierNames(getVariable(second))).toContain('test bonus');

    second.deactivateBonus(bonus);
    expect(modifierNames(getVariable(second))).toEqual(before[1]);
    expect(() => second.deactivateBonus(bonus)).toThrow('not active');
}

function testTemporary(className, props, getVariable, getTargets) {
    const [first, second] = getTargets();
    const bonus = new bonuses[className]({ name: 'test bonus', amount: 0.1, duration: 4, timer, ...props });
    const getModifier = target => getVariable(target).modifiers.find(modifier => modifier.name === 'test bonus');

    first.activateBonus(bonus);
    first.deactivateBonus(bonus); // This is what happens when a one-day event ends
    timer.forceTick();
    second.activateBonus(bonus);

    // Fades from 0.1 to 0 over 4 days, and the second target is a day behind
    for (const [expectedFirst, expectedSecond] of [[0.075, 0.1], [0.05, 0.075], [0.025, 0.05], [undefined, 0.025], [undefined, undefined]]) {
        [[first, expectedFirst], [second, expectedSecond]].forEach(([target, expected]) => {
            if (expected === undefined) {
                expect(getModifier(target)).toBeUndefined();
            } else {
                expect(getModifier(target).variable.currentValue).toBeCloseTo(expected, 6);
            }
        });
        timer.forceTick();
    }
}

describe('bonuses that can be undone work on two targets at once', () => {
    test.each(REVERSIBLE_SETTLEMENT_BONUSES)('%s', (className, props, getVariable) => {
        testReversible(className, props, getVariable, () => settlements);
    });
    test.each(CHARACTER_BONUSES)('%s', (className, props, getVariable) => {
        testReversible(className, props, getVariable, () => characters);
    });
    test('ChangePriceBonus', () => {
        const price = settlement => settlement.idealPrices[Resources.food.name];
        const before = settlements.map(price);
        const bonus = new bonuses.ChangePriceBonus({ name: 'test bonus', resource: Resources.food, amount: 2 });
        settlements.forEach(s => s.activateBonus(bonus));
        settlements.forEach((s, i) => expect(price(s)).toBeCloseTo(2*before[i]));
        settlements[0].deactivateBonus(bonus);
        expect(price(settlements[0])).toBeCloseTo(before[0]);
        expect(price(settlements[1])).toBeCloseTo(2*before[1]);
        settlements[1].deactivateBonus(bonus);
        expect(price(settlements[1])).toBeCloseTo(before[1]);
    });
});

describe('temporary bonuses last their full duration, even if deactivated earlier', () => {
    test.each(TEMPORARY_SETTLEMENT_BONUSES)('%s', (className, props, getVariable) => {
        testTemporary(className, props, getVariable, () => settlements);
    });
    test.each(TEMPORARY_CHARACTER_BONUSES)('%s', (className, props, getVariable) => {
        testTemporary(className, props, getVariable, () => characters);
    });
    test('a multiplication fades from the amount to 1', () => {
        const bonus = new bonuses.TemporaryGeneralProductivityBonus({ name: 'test bonus', amount: 0.8, type: multiplication, duration: 2, timer });
        settlements[0].activateBonus(bonus);
        const modifier = settlements[0].generalProductivity.modifiers.find(m => m.name === 'test bonus');
        expect(modifier.variable.currentValue).toBeCloseTo(0.8);
        timer.forceTick();
        expect(modifier.variable.currentValue).toBeCloseTo(0.9);
        timer.forceTick();
        expect(settlements[0].generalProductivity.modifiers).not.toContain(modifier);
    });
});

// [class, props, the number it changes, by how much]
const PERMANENT_BONUSES = [
    ['SpecificBuildingChangeSizeBonus', { building: Farm.name, amount: -2 }, s => building(s, Farm).size.currentValue, -2],
    ['ChangePopulationBonus', { amount: -3 }, s => s.populationSizeInternal.currentValue, -3],
    ['UnlockBuildingBonus', { building: CoalMine.name }, s => Number(building(s, CoalMine).unlocked), 1],
    ['UnlockBuildingUpgradeBonus', { building: Housing.name, upgrade: Housing.woodenHuts }, s => Number(building(s, Housing).upgrades[0].unlocked), 1],
    // An id, as the terrain may have one already
    ['AddNewBuildingBonus', { buildingType: BogIronPit, id: 'second bog iron pit', size: 1 }, s => s.resourceBuildings.filter(b => b.name === BogIronPit.name).length, 1],
];

test.each(PERMANENT_BONUSES)('%s is permanent, on both settlements', (className, props, getNumber, change) => {
    const before = settlements.map(getNumber);
    const bonus = new bonuses[className](props);
    settlements.forEach(s => s.activateBonus(bonus));
    settlements.forEach(s => s.deactivateBonus(bonus));
    settlements.forEach((s, i) => expect(getNumber(s)).toBeCloseTo(before[i] + change));
});

test('ChangePopulationBonus changes the population without counting the growth of the day twice', () => {
    timer.forceTick();
    timer.forceTick(); // The population no longer stays the same
    // The base value is the population at the start of the day, the current value includes the growth of today
    const population = settlements[0].populationSizeInternal;
    const before = population.baseValue;
    expect(Math.abs(population.currentValue - before)).toBeGreaterThan(0.01);
    settlements[0].activateBonus(new bonuses.ChangePopulationBonus({ amount: 10 }));
    expect(population.baseValue).toBeCloseTo(before + 10, 6);
});

test('every bonus class is tested above', () => {
    const tested = [REVERSIBLE_SETTLEMENT_BONUSES, CHARACTER_BONUSES, TEMPORARY_SETTLEMENT_BONUSES, TEMPORARY_CHARACTER_BONUSES, PERMANENT_BONUSES]
        .flat().map(([className]) => className).concat('ChangePriceBonus');
    const notEffects = ['addModifier', 'Bonus', 'SettlementBonus', 'CharacterBonus', 'ActiveBonuses', 'BEFORE_MULTIPLIERS'];
    expect(tested.concat(notEffects).sort()).toEqual(Object.keys(bonuses).sort());
});

test('one bonus affects every building with that name', () => {
    settlements[0].activateBonus(new bonuses.AddNewBuildingBonus({ buildingType: CoalMine, id: 'second coal mine' }));
    const mines = settlements[0].resourceBuildings.filter(b => b.name === CoalMine.name);
    expect(mines).toHaveLength(2);
    const before = mines.map(mine => mine.size.max.currentValue);
    const bonus = new bonuses.SpecificBuildingMaxSizeBonus({ building: CoalMine.name, amount: 2 });
    settlements[0].activateBonus(bonus);
    expect(mines.map(mine => mine.size.max.currentValue)).toEqual(before.map(max => max + 2));
    settlements[0].deactivateBonus(bonus);
    expect(mines.map(mine => mine.size.max.currentValue)).toEqual(before);
});

test('"Using the shavings" makes the charcoal kiln use less wood for the same amount of coal', () => {
    const settlement = settlements[0];
    const kiln = building(settlement, CharcoalKiln);
    kiln.setNewFilledJobs(3);
    const getWoodDemand = () => settlement.resourceStorages.find(storage => storage.resource === Resources.wood)
        .demands.find(demand => demand.amount.owner === kiln).amount.currentValue;
    const [coalBefore, woodBefore] = [kiln.theoreticalProduction.currentValue, getWoodDemand()];
    expect(coalBefore).toBeGreaterThan(0);
    const research = settlement.research.charcoal.find(item => item.name === 'Using the shavings');
    research.researchBonuses.forEach(bonus => settlement.activateBonus(bonus));
    expect(kiln.theoreticalProduction.currentValue).toBe(coalBefore);
    expect(getWoodDemand()).toBeCloseTo(woodBefore/1.1);
});

test('activating a bonus twice on the same target fails loudly', () => {
    const bonus = new bonuses.HealthBonus({ amount: 1.1 });
    settlements[0].activateBonus(bonus);
    expect(() => settlements[0].activateBonus(bonus)).toThrow('already active');
});
