/**
 * events.test.js
 *
 * Plays events on a real game, without waiting for the dice: events are fired by hand with fireEvent(),
 * and everything else is banned.
 */

import React from 'react';
import { render, screen, fireEvent as fireClick } from '@testing-library/react';
import Game from '../game';
import { EventComponent } from './EventComponent';
import { MilitaryUnits } from '../settlement/military';
import { VariableModifier, addition, multiplication } from '../UIUtils';
import { Farm, Housing, HuntingCabin, IronMine, Library } from '../settlement/building';
import { Resources } from '../settlement/resource';
import { roundNumber, titleCase } from '../utils';
import { ChangePopulationBonus } from '../settlement/bonus';
import { getProbabilities, successToQualityText } from '../rolling';
import { HarvestEvent } from './settlementEvents';
import { ProbabilisticEventChoice, TemporaryEventDisabled } from './event';
import { playerActions } from '../playerActions';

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

/** Makes an event happen today, as if the dice had decided it. */
function fireEvent(game, name) {
    const event = getEvent(game, name);
    const { bannedUntil } = event;
    event.lastChecked = game.gameClock.currentValue;
    event.bannedUntil = -1e9;
    const shouldFire = jest.spyOn(event, 'eventShouldFire').mockReturnValue(true);
    event.triggerChecks();
    shouldFire.mockRestore();
    event.bannedUntil = bannedUntil;
    expect(event.isActive()).toBe(true);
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

    test('the message calls the harvest the same as the top bar', () => {
        const game = makeGame();
        const harvest = game.globalEvents.find(event => event instanceof HarvestEvent);
        for (const roll of [0.01, 0.69, 0.99, 0.71]) {
            jest.spyOn(Math, 'random').mockReturnValue(roll);
            tick(game, 12);
            const quality = titleCase(successToQualityText(harvest.occurrence.harvestSuccess)); // As in hud.js
            expect(game.messageLog[game.messageLog.length - 1].text).toMatch(new RegExp(`^🌾 Harvest: ${quality} \\(`));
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

    test.each([[5, 4, 3], [6, 5, 3], [7, 6, 4]])('a pestilence of %i days lasts %i when the sick are quarantined, %i with their families', (days, quarantined, withFamilies) => {
        for (const [choice, expected] of [['Quarantine the sick', quarantined], ['Quarantine the sick and their families', withFamilies]]) {
            const game = makeGame();
            const event = fireEvent(game, 'pestilence');
            event.eventDuration.setNewBaseValue(days, 'test');
            choose(event, choice);
            expect(event.eventDuration.currentValue).toBe(expected);
            tick(game, expected - 1);
            expect(event.isActive()).toBe(true);
            tick(game, 1);
            expect(event.isActive()).toBe(false);
        }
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
    random.mockReturnValue(0.99); // Would be a failure
    expect(event.appliedChoice.getText()).toContain('Rolled major success');
    tick(game, 1);
    expect(event.isActive()).toBe(false);
    expect(event.appliedChoice.getText()).toContain('Rolled major success');
    expect(hasModifier(game.settlements[0].localLegitimacy, 'consolidated power')).toBe(true);
});

describe('tribute to bandits', () => {
    test.each([[100, 100 - 48], [48, 0]])('with %i gold leaves %i', (gold, goldAfter) => {
        const game = makeGame({ startingTreasury: gold });
        const event = fireEvent(game, 'bandit raid');
        expect(playerActions.chooseForEvent.do(game, { event, choice: 'Pay tribute (costs 48 gold)' })).toEqual({ allowed: true, reason: null });
        expect(game.treasury.baseValue).toBe(goldAfter);
        expect(game.bankrupt.currentValue).toBe(0);
    });

    test.each([[47, 'The tribute is 48 gold, and you have 47 now'], [-3.456, 'The tribute is 48 gold, and you have -3.46 now']])(
        'is refused without the gold, with %d (question 58)', (gold, reason) => {
            const game = makeGame({ startingTreasury: gold });
            const event = fireEvent(game, 'bandit raid');
            expect(playerActions.chooseForEvent.do(game, { event, choice: 'Pay tribute (costs 48 gold)' })).toEqual({ allowed: false, reason });
            expect(event.appliedChoice).toBe(null);
            expect(game.treasury.baseValue).toBe(gold);
            expect(playerActions.chooseForEvent.can(game, { event, choice: 'Do nothing (they will raid)' }).allowed).toBe(true);
        });
    test('the refusal says that the treasury on the top bar has today\'s sales in it, which come in at the end of the day', () => {
        const game = makeGame({ startingTreasury: 40 });
        const event = fireEvent(game, 'bandit raid');
        game.treasury.addModifier(new VariableModifier({ name: 'sold today', startingValue: 10, type: addition }));
        expect(game.treasury.currentValue).toBeGreaterThan(48);
        expect(playerActions.chooseForEvent.do(game, { event, choice: 'Pay tribute (costs 48 gold)' })).toEqual({ allowed: false,
            reason: 'The tribute is 48 gold, and you have 40 now. The treasury on the top bar, 50, has today\'s sales in it, which only come in at the end of the day' });
    });
});

describe('the bandits of a raid (questions 57, 59 and 63)', () => {
    const setArmy = (settlement, count) => getStorage(settlement, Resources.ironSpears).amount.setNewBaseValue(count, 'test');

    test('fighting is refused without soldiers', () => {
        const game = makeGame();
        const event = fireEvent(game, 'bandit raid');
        expect(playerActions.chooseForEvent.can(game, { event, choice: 'Fight them off' })).toEqual({ allowed: false, reason: 'You have no soldiers' });
        setArmy(game.settlements[0], 1); // Also while the raid waits for an answer
        expect(playerActions.chooseForEvent.can(game, { event, choice: 'Fight them off' })).toEqual({ allowed: true, reason: null });
    });

    test('their number is 0.15 × the population + 0.25 × your army strength^0.75, rounded down', () => {
        const game = makeFixedGame(0.5); // Strategy 0.4
        const [settlement] = game.settlements;
        const event = fireEvent(game, 'bandit raid');
        const { bandits } = event.occurrence.vars;
        const expected = () => Math.floor(0.15*settlement.populationSizeExternal.currentValue + 0.25*settlement.armyStrength.currentValue**0.75);
        expect(settlement.populationSizeExternal.currentValue).toBe(60);
        expect(bandits.currentValue).toBe(9);
        const counts = [10, 30, 100, 300].map(soldiers => {
            setArmy(settlement, soldiers);
            expect(bandits.currentValue).toBe(expected());
            return [settlement.armyStrength.currentValue, bandits.currentValue];
        });
        expect(counts.map(([, count]) => count)).toEqual([10, 12, 17, 28]);
        // A larger army pays off: the bandits are fewer per strength of the army, and more of them come only slowly
        counts.slice(1).forEach(([strength, count], i) => expect(count / strength).toBeLessThan(counts[i][1] / counts[i][0]));
        const tooltip = bandits.explanations.map(({ variable, text }) => variable ? variable.name : text);
        expect(tooltip).toEqual(expect.arrayContaining(['bandits drawn by the people', 'Army strength']));
    });

    test('the battle is against the bandits that there are when the player chooses to fight', () => {
        const game = makeGame();
        const [settlement] = game.settlements;
        const event = fireEvent(game, 'bandit raid');
        setArmy(settlement, 40);
        const { bandits } = event.occurrence.vars;
        choose(event, 'Fight them off');
        const { enemyArmy } = event.occurrence.battle;
        expect(enemyArmy.bows.count + enemyArmy.melee.count).toBe(bandits.currentValue);
    });

    test('the text gives the stakes before the player chooses, with numbers that follow the settlement', () => {
        const game = makeFixedGame(0.5);
        const [settlement] = game.settlements;
        const event = fireEvent(game, 'bandit raid');
        const lines = event.getText();
        expect(lines).toEqual([
            '9 bandits threaten Village 1, against your army strength of 0. About 60% of them are spearmen (attack 1), 30% archers (attack 1.2) and the rest swordsmen (attack 2).',
            'Pay tribute: 48 gold, and you look weak.',
            'Fight them off: of your soldiers who fall, 40% die and the others are injured. If you lose, they raid as if you had done nothing. '
                + 'If you flee, they raid too, but worse: 7.5% to 18% of the people die, each building they damage loses up to 2 sizes, and you lose legitimacy.',
            'Do nothing: they take everything in storage, weapons too, but no gold, research, labour time or armed soldiers. They damage 1 to 3 buildings that can burn, and kill 5% to 8% of the people.',
            header('bandit raid', 1, false),
        ]);
        setArmy(settlement, 10);
        const strength = roundNumber(settlement.armyStrength.currentValue, settlement.armyStrength.displayRound);
        expect(event.getText()[0]).toBe(`10 bandits threaten Village 1, against your army strength of ${strength}. ${lines[0].split('. ')[1]}`);
        // For the pop-up, the numbers are Variables with their tooltips
        const [withVariables] = event.getText({ withVariables: true });
        expect(withVariables.text).toMatch(/^\{bandits\} bandits threaten Village 1, against your army strength of \{armyStrength\}\./);
        expect(withVariables.vars.armyStrength).toBe(settlement.armyStrength);
    });

    test.each(['Pay tribute', 'Do nothing (they will raid)', 'Fight them off'])('once answered (%s), the stakes are no longer shown, so nothing in the text changes (question 91)', choiceName => {
        const game = makeFixedGame(0.5);
        const [settlement] = game.settlements;
        setArmy(settlement, 5);
        const event = fireEvent(game, 'bandit raid');
        choose(event, choiceName);
        const answered = event.getText();
        expect(answered).toEqual([header('bandit raid', 1, false)]);
        expect(event.getText({ withVariables: true })).toEqual(answered);
        setArmy(settlement, 50);
        expect(event.getText()).toEqual(answered);
    });

    test('other events still show their text once answered', () => {
        const game = makeGame();
        const event = fireEvent(game, 'court intrigue');
        choose(event, 'Do nothing');
        expect(event.getText()[0]).toBe('Some nobles are plotting to acquire more power');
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
        expect(event.getEventChoices()[0].getText()).toContain('Decrease size of iron mine by 1');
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

describe('BanditRaid', () => {
    const SOLDIERS = [[Resources.ironSpears, 6], [Resources.shortbowmen, 4]];

    function makeRaidGame(battleCasualtyDeathRate = 0.4, soldiers = SOLDIERS) {
        const game = makeGame({ battleCasualtyDeathRate });
        const settlement = game.settlements[0];
        for (const resource of [Resources.ironWeaponry, Resources.bows]) {
            getStorage(settlement, resource).amount.setNewBaseValue(20, 'test');
        }
        soldiers.forEach(([unit, count]) => expect(settlement.armSoldiers(unit, count)).toBe(true));
        return { game, settlement };
    }

    const getAmount = (settlement, resource) => getStorage(settlement, resource).amount.baseValue;
    const getUnits = settlement => MilitaryUnits.allUnitNames.map(name => ({
        name, count: settlement.resourceStorages.find(storage => storage.resource.name === name).amount.baseValue,
    }));
    const countSoldiers = settlement => getUnits(settlement).reduce((sum, { count }) => sum + count, 0);

    function expectStrengthToMatchUnits(settlement) {
        const attack = getUnits(settlement).reduce((sum, { name, count }) => sum + count*MilitaryUnits.attackValues[name], 0);
        const strategyEffect = settlement.armyStrengthStrategyModifier.variable.currentValue;
        expect(settlement.armyStrength.currentValue).toBeCloseTo(attack*strategyEffect);
    }

    /** Fights until the end. `strength` decides who wins: the enemy's strength is divided by it. */
    function fight(game, strength) {
        const event = fireEvent(game, 'bandit raid');
        choose(event, 'Fight them off');
        event.occurrence.battle.enemyArmy.melee.strength.addModifier(new VariableModifier({ startingValue: 1/strength, type: multiplication }));
        event.advanceBattle('move_in');
        for (let i = 0; i < 20 && !event.occurrence.battle.ended; i++) event.advanceBattle('clash');
        return event;
    }

    test('a raid takes goods and weapons, but not research, labour time or soldiers', () => {
        const { game, settlement } = makeRaidGame();
        const kept = [Resources.research, Resources.labourTime, ...SOLDIERS.map(([unit]) => unit)];
        const getKept = () => kept.map(resource => getAmount(settlement, resource));
        settlement.resourceStorages.filter(storage => storage.cumulates && !kept.includes(storage.resource))
            .forEach(storage => storage.resource.storageMultiplier && storage.amount.setNewBaseValue(10, 'test'));
        const before = getKept();
        choose(fireEvent(game, 'bandit raid'), 'Do nothing');
        for (const resource of [Resources.food, Resources.wood, Resources.ironWeaponry, Resources.bows]) {
            expect(getAmount(settlement, resource)).toBe(0);
        }
        expect(getKept()).toEqual(before);
        expect(before.every(amount => amount > 0)).toBe(true);
        expectStrengthToMatchUnits(settlement);
    });

    test('civilians killed in a raid are removed from the population once', () => {
        const { game, settlement } = makeRaidGame();
        const before = settlement.populationSizeInternal.currentValue;
        const event = fireEvent(game, 'bandit raid');
        choose(event, 'Do nothing');
        expect(event.occurrence.raidSummary.civilianDeaths).toBeGreaterThan(0);
        expect(settlement.populationSizeInternal.baseValue).toBeCloseTo(before - event.occurrence.raidSummary.civilianDeaths);
    });

    test.each([
        ['won', 3, 1], ['won', 3, 0.4], ['won', 3, 0], ['lost', 0.2, 1], ['lost', 0.2, 0.4], ['lost', 0.2, 0],
    ])('battle %s with strength %d and death rate %d: the dead leave the army and the population once', (result, strength, deathRate) => {
        const { game, settlement } = makeRaidGame(deathRate);
        const [soldiers, population] = [countSoldiers(settlement), settlement.populationSizeInternal.baseValue];
        const event = fight(game, strength);
        const { playerWon, report: { casualties, dead, injured, raidSummary } } = event.occurrence.battle;
        expect(playerWon).toBe(result === 'won');
        expect(casualties).toBeGreaterThan(0);
        expect(dead).toBe(Math.round(casualties*deathRate));
        expect(dead + injured).toBe(casualties);
        expect(countSoldiers(settlement)).toBe(soldiers - dead);
        expectStrengthToMatchUnits(settlement);
        const civilianDeaths = raidSummary ? raidSummary.civilianDeaths : 0;
        // A day's growth is less than 0.5
        expect(Math.abs(settlement.populationSizeInternal.baseValue - (population - dead - civilianDeaths))).toBeLessThan(0.5);
    });

    test('only melee soldiers die if there were no archers among the casualties', () => {
        const { game, settlement } = makeRaidGame(1);
        const event = fight(game, 3);
        expect(event.occurrence.battle.playerArmy.bows.fallen).toBe(0);
        expect(getAmount(settlement, Resources.shortbowmen)).toBe(4);
        expect(getAmount(settlement, Resources.ironSpears)).toBe(6 - event.occurrence.battle.report.dead);
    });

    test.each([[0, 0.2], [0.999, 0.3]])('after a victory the weapons of the dead are recovered, except for those that broke (rolling %d)', (roll, proportionBroken) => {
        const { game, settlement } = makeRaidGame(1);
        const event = fireEvent(game, 'bandit raid');
        choose(event, 'Fight them off');
        const { playerArmy, enemyArmy } = event.occurrence.battle;
        [[Resources.ironSpears, 0], [Resources.ironSwords, 4], [Resources.longbowmen, 2], [Resources.shortbowmen, 0]]
            .forEach(([unit, count]) => getStorage(settlement, unit).amount.setNewBaseValue(count, 'test'));
        playerArmy.melee.takeCasualties(4);
        playerArmy.bows.takeCasualties(2);
        enemyArmy.bows.takeCasualties(1e9);
        enemyArmy.melee.takeCasualties(1e9);
        const before = [Resources.ironWeaponry, Resources.bows].map(resource => getAmount(settlement, resource));
        jest.spyOn(Math, 'random').mockReturnValue(roll);
        event.advanceBattle('clash');
        const { playerWon, report } = event.occurrence.battle;
        expect(playerWon).toBe(true);
        // 4 swords of 2 iron weaponry each, and 2 long bows of 5 bows each
        const [brokenSwords, brokenBows] = [8, 10].map(total => Math.round(total*proportionBroken));
        expect(report.weapons).toEqual([
            { name: 'bows', recovered: 10 - brokenBows, broken: brokenBows, didNotFit: 0 },
            { name: 'iron weaponry', recovered: 8 - brokenSwords, broken: brokenSwords, didNotFit: 0 },
        ]);
        expect(getAmount(settlement, Resources.ironWeaponry)).toBe(before[0] + 8 - brokenSwords);
        expect(getAmount(settlement, Resources.bows)).toBe(before[1] + 10 - brokenBows);
    });

    test.each(['lost', 'fled'])('the weapons of the dead are lost if the battle is %s', result => {
        const { game, settlement } = makeRaidGame(1);
        const event = fireEvent(game, 'bandit raid');
        choose(event, 'Fight them off');
        const { playerArmy, enemyArmy } = event.occurrence.battle;
        playerArmy.melee.takeCasualties(3);
        enemyArmy.melee.strength.addModifier(new VariableModifier({ startingValue: 100, type: multiplication }));
        playerArmy.bows.takeCasualties(4);
        event.advanceBattle(result === 'fled' ? 'flee' : 'move_in');
        const { playerWon, playerFled, report } = event.occurrence.battle;
        expect([playerWon, playerFled]).toEqual([false, result === 'fled']);
        expect(report.dead).toBe(result === 'fled' ? 7 : 10);
        expect(report.weapons).toEqual([]);
        expect([Resources.ironWeaponry, Resources.bows].map(resource => getAmount(settlement, resource))).toEqual([0, 0]);
    });

    test.each([['lost', 1], ['lost', 0.4], ['fled', 1], ['fled', 0]])('if the battle is %s, all the dead are mourned (death rate %d)', (result, deathRate) => {
        const { game, settlement } = makeRaidGame(deathRate);
        const event = fireEvent(game, 'bandit raid');
        choose(event, 'Fight them off');
        const { playerArmy, enemyArmy } = event.occurrence.battle;
        playerArmy.melee.takeCasualties(5);
        enemyArmy.melee.strength.addModifier(new VariableModifier({ startingValue: 100, type: multiplication }));
        playerArmy.bows.takeCasualties(4);
        const population = settlement.populationSizeExternal.currentValue;
        event.advanceBattle(result === 'fled' ? 'flee' : 'move_in');
        const { dead, raidSummary: { civilianDeaths } } = event.occurrence.battle.report;
        expect(dead > 0).toBe(deathRate > 0);
        const getPenalty = (variable, name) => variable.modifiers.find(modifier => modifier.name.startsWith(name)).variable.currentValue;
        const proportionKilled = (dead + civilianDeaths) / population;
        expect(getPenalty(settlement.happiness, 'mourning battle losses')).toBeCloseTo(-(0.1 + 0.5*proportionKilled));
        expect(getPenalty(settlement.health, 'injuries from battle')).toBeCloseTo(-(0.05 + 0.3*proportionKilled));
    });

    test('fleeing shows the report, and the clock runs again once it is closed', () => {
        const { game } = makeRaidGame();
        const event = fireEvent(game, 'bandit raid');
        choose(event, 'Fight them off');
        render(<EventComponent game={game} event={event} />);
        fireClick.click(screen.getByText('Flee'));
        expect(event.occurrence.battle.playerFled).toBe(true);
        expect(event.occurrence.battle.report.raidSummary.civilianDeaths).toBeGreaterThan(0);
        expect(game.gameClock.isForceStopped()).toBe(true);
        fireClick.click(screen.getByText('Close battle report'));
        expect(game.gameClock.isForceStopped()).toBe(false);
        expect(screen.queryByText('Close battle report')).toBe(null);
    });

    test.each(['Pay tribute', 'Do nothing'])('the report of the last raid is gone in the next one (%s)', choice => {
        const { game } = makeRaidGame();
        const event = fireEvent(game, 'bandit raid');
        choose(event, choice);
        expect(event.occurrence.tributePaid || event.occurrence.raidSummary).toBeTruthy();
        tick(game, 2);
        fireEvent(game, 'bandit raid');
        const { tributePaid, raidSummary, battle } = event.occurrence;
        expect([tributePaid, raidSummary, battle]).toEqual([undefined, undefined, undefined]);
    });
});

// ─── Every event, with all its choices and rolls ──────────────────────────────

/** Everything that events can change. The modifiers are listed as 'variable: modifier name = value'. */
function readEffects(game) {
    const [settlement] = game.settlements;
    const variables = {
        happiness: settlement.happiness, health: settlement.health, legitimacy: settlement.localLegitimacy,
        productivity: settlement.generalProductivity, 'trade factor': settlement.tradeFactor,
        'coal demand': settlement.popDemands.coal.idealAmount,
        farm: settlement.getBuildingByName(Farm.name).productivity,
        'hunting cabin': settlement.getBuildingByName(HuntingCabin.name).productivity,
    };
    return {
        modifiers: Object.entries(variables).flatMap(([variableName, variable]) => variable.modifiers.map(modifier => ({
            modifier, text: `${variableName}: ${modifier.name.split(' from Event')[0]} = ${roundNumber(modifier.variable.currentValue, 3)}`,
        }))),
        amounts: {
            population: settlement.populationSizeInternal.baseValue, gold: game.treasury.baseValue,
            food: getStorage(settlement, Resources.food).amount.baseValue,
            buildings: settlement.getBuildings().reduce((total, building) => total + building.size.currentValue, 0),
        },
    };
}

/** What was added since `before`, e.g. ['happiness: warm spell happiness = 0.08', 'population -3'] */
function getChanges(game, before) {
    const after = readEffects(game);
    const oldModifiers = before.modifiers.map(({ modifier }) => modifier);
    return [
        ...after.modifiers.filter(({ modifier }) => !oldModifiers.includes(modifier)).map(({ text }) => text),
        ...Object.keys(after.amounts).map(name => [name, roundNumber(after.amounts[name] - before.amounts[name], 2)])
            .filter(([, change]) => change !== 0).map(([name, change]) => `${name} ${change}`),
    ];
}

/** A game without anything random in it. Every roll of an event is `roll`. */
function makeFixedGame(roll) {
    const game = makeGame();
    const [settlement] = game.settlements;
    [settlement.leader.strategy, settlement.leader.diplomacy, settlement.leader.administration].forEach(skill => {
        skill.setModifiers([]);
        skill.setNewBaseValue(0.4, 'test');
    });
    settlement.getBuildingByName(IronMine.name).forceNewSize(10);
    settlement.getBuildingByName(IronMine.name).setNewFilledJobs(10);
    getStorage(settlement, Resources.food).amount.setNewBaseValue(100, 'test');
    jest.spyOn(Math, 'random').mockReturnValue(roll);
    return game;
}

/** Fires an event on a fixed game, optionally makes a choice, and waits until it is over. Returns what happened. */
function play(game, name, choiceName = null, choiceRoll = 0.5) {
    const before = readEffects(game);
    const startDay = game.gameClock.currentValue;
    const event = fireEvent(game, name);
    const result = { text: event.getText(), effects: getChanges(game, before) };
    expect(game.gameClock.isForceStopped()).toBe(event.forcePause);
    if (event.getEventChoices().length > 0) {
        const beforeChoice = readEffects(game);
        Math.random.mockReturnValue(choiceRoll);
        choose(event, choiceName || event.getEventChoices()[0].name);
        result.chosen = event.appliedChoice.getText();
        result.choiceEffects = getChanges(game, beforeChoice);
        expect(game.gameClock.isForceStopped()).toBe(false);
        expect(() => event.applyChoice(event.appliedChoice)).toThrow();
    }
    while (event.isActive() && game.gameClock.currentValue < startDay + 30) tick(game, 1);
    result.days = game.gameClock.currentValue - startDay;
    const oldModifiers = before.modifiers.map(({ modifier }) => modifier);
    result.left = readEffects(game).modifiers.filter(({ modifier }) => !oldModifiers.includes(modifier))
        .map(({ text }) => text).filter(text => !text.includes('weather on the harvest'));
    return result;
}

const header = (name, days, hasEffects) => `Event ${name} will last for ${days} ${days === 1 ? 'day' : 'days'}${hasEffects ? ' and has following effects:' : ''}`;

describe('nobody dies who is not there', () => {
    test('a fire in a village of one kills one person at most, and says so', () => {
        const game = makeGame({ startingPopulation: 1 });
        const [settlement] = game.settlements;
        jest.spyOn(Math, 'random').mockReturnValue(0.99); // A failure: at least 2 would die
        const event = fireEvent(game, 'fire!');
        expect(settlement.populationSizeInternal.baseValue).toBeGreaterThan(0);
        expect(settlement.populationSizeExternal.currentValue).toBe(0);
        expect(event.getText()).toContain('Decrease population of the settlement by 1');
    });
    test('wolves and the hunt for them kill one person at most in a village of one', () => {
        const game = makeGame({ startingPopulation: 1 });
        const [settlement] = game.settlements;
        jest.spyOn(Math, 'random').mockReturnValue(0.99); // A failure: somebody dies
        const event = fireEvent(game, 'wolf attack');
        const hunt = event.getEventChoices().find(choice => choice.name === 'Hunt the wolves down');
        const chances = getProbabilities(hunt.successChance.currentValue);
        Math.random.mockReturnValue(chances.majorSuccessText + chances.successText + chances.majorFailureText / 2); // Another one dies
        choose(event, 'Hunt the wolves down');
        expect(hunt.lastRoll).toBe('major failure');
        expect(settlement.populationSizeInternal.baseValue).toBeGreaterThan(0);
        expect(settlement.populationSizeExternal.currentValue).toBe(0);
    });
    test('a change of the population never leaves it at 0 or below', () => {
        const game = makeGame({ startingPopulation: 5 });
        const [settlement] = game.settlements;
        const population = settlement.populationSizeInternal;
        const errors = jest.spyOn(console, 'error');
        settlement.activateBonus(new ChangePopulationBonus({ name: 'test', amount: -100 }));
        expect(population.baseValue).toBeCloseTo(0.65); // A part of a person is left, so homelessness can be divided by it
        expect(settlement.populationSizeExternal.currentValue).toBe(0);
        population.setNewBaseValue(3, 'test');
        settlement.activateBonus(new ChangePopulationBonus({ name: 'test', amount: -100 }));
        expect(population.baseValue).toBe(1);
        expect(errors).not.toHaveBeenCalled();
    });
});

describe('what an event does', () => {
    // [event, roll, days, what it says (apart from the header), effects, what is left after the last day]
    test.each([
        ['crop blight', 0.5, 6, ['Decrease productivity of farm by 20%'], ['farm: effect of crop blight = 0.8'], []],
        ['local miracle', 0.5, 18, ['Increase happiness by 0.2 (before multipliers) for up to 18 days'], ['happiness: effect of local miracle = 0.2'], []],
        ['iron mine shaft collapse', 0.5, 1,
            ['Decrease population of the settlement by 2', 'Decrease happiness by 0.03 (before multipliers) for up to 12 days'],
            ['happiness: grieving death from mine collapse = -0.03', 'population -2'], ['happiness: grieving death from mine collapse = -0.027']],
        ['fire!', 0.01, 1, ['Decrease size of farm by 1'], ['buildings -1'], []],
        ['fire!', 0.1, 1, ['Decrease size of farm by 1'], ['buildings -1'], []],
        ['fire!', 0.9, 1,
            ['Decrease size of library by 1', 'Decrease population of the settlement by 2', 'Decrease happiness by 0.04 (before multipliers) for up to 18 days'],
            ['happiness: grieving death from fire = -0.04', 'population -2', 'buildings -1'], ['happiness: grieving death from fire = -0.038']],
        ['fire!', 0.2, 1,
            ['Decrease size of Mud Huts by 3', 'Decrease population of the settlement by 10', 'Decrease happiness by 0.08 (before multipliers) for up to 18 days'],
            ['happiness: grieving death from fire = -0.08', 'population -10', 'buildings -3'], ['happiness: grieving death from fire = -0.076']],
        ['warm spell', 0.5, 6,
            ['Increase happiness by 0.08 (before multipliers) for up to 6 days', 'Decrease coal demand by 30%'],
            ['happiness: warm spell happiness = 0.08', 'coal demand: warm spell coal reduction = 0.7'], []],
        ['hunting game surplus', 0.5, 6, ['Increase productivity of hunting cabin by 30%', 'The event dry hunting lands cannot fire for another 6 days'], ['hunting cabin: hunting game surplus = 1.3'], []],
        ['dry hunting lands', 0.5, 8, ['Decrease productivity of hunting cabin by 50%', 'The event hunting game surplus cannot fire for another 8 days'], ['hunting cabin: dry hunting lands = 0.5'], []],
        ['blizzard', 0.5, 3,
            ['Decrease productivity of farm by 25%', 'Decrease productivity by 15%', 'Increase coal demand by 1 (before multipliers)', 'Decrease trade factor by 0.5 (before multipliers)'],
            ['productivity: blizzard productivity penalty = 0.85', 'trade factor: blizzard trade penalty = -0.5',
                'coal demand: blizzard coal demand = 1', 'farm: blizzard farm penalty = 0.75'], []],
        ['nomads arrive', 0.5, 1, [], [], []],
        ['bandit raid', 0.5, 1, [], [], ['legitimacy: seen as weak for paying tribute = -0.049']],
    ])('%s, rolling %d', (name, roll, days, text, effects, left) => {
        const game = makeFixedGame(roll);
        const result = play(game, name);
        const stakes = { 'bandit raid': 4, 'fire!': 1 }[name] || 0; // Their text comes first, see 'the bandits of a raid' and 'a fire says which building burned'
        expect(result.text.slice(stakes)).toEqual([header(name, days, effects.length > 0), ...text]);
        expect(result.effects).toEqual(effects);
        if (name !== 'nomads arrive') expect(result.left).toEqual(left);
        expect(result.days).toBe(days);
    });

    // The flavour text comes before the header
    test.each([
        ['pestilence', 0.01, 5, ['A mild illness is spreading through the settlement. Severity: mild (1/3) — health reduced to 82% for 5 days.',
            'Decrease health by 18%'], ['health: pestilence = 0.82']],
        ['pestilence', 0.4, 6, ['A serious pestilence has broken out. Severity: moderate (2/3) — health reduced to 64% for 6 days.',
            'Decrease health by 36%'], ['health: pestilence = 0.64']],
        ['pestilence', 0.5, 6, ['A serious pestilence has broken out. Severity: moderate (2/3) — health reduced to 14% for 6 days.',
            'Decrease health by 86.1%'], ['health: pestilence = 0.139']],
        ['pestilence', 0.99, 7, ['A devastating plague has struck the settlement. Severity: severe (3/3) — health reduced to 9% for 7 days.',
            'Decrease health by 90.7%'], ['health: pestilence = 0.093']],
        ['wolf attack', 0.1, 1, ['Some wolves attacked and we got lucky, no one was hurt'], []],
        ['wolf attack', 0.3, 1, ['Some wolves attacked and they killed some villagers', 'Decrease population of the settlement by 1',
            'Decrease happiness by 5% for up to 12 days'], ['happiness: grieving death from wolf attack = 0.95', 'population -1']],
        ['wolf attack', 0.99, 1, ['Some wolves attacked and they killed some villagers', 'Decrease population of the settlement by 4',
            'Decrease happiness by 15% for up to 12 days'], ['happiness: grieving death from wolf attack = 0.85', 'population -4']],
        ['wolf attack', 0.5, 1, ['Some wolves attacked and they killed some villagers', 'Decrease population of the settlement by 6',
            'Decrease happiness by 25% for up to 12 days'], ['happiness: grieving death from wolf attack = 0.75', 'population -6']],
        ['court intrigue', 0.5, 1, ['Some nobles are plotting to acquire more power', 'Decrease local legitimacy by 5% for up to 60 days'],
            ['legitimacy: plotting nobles = 0.95']],
        ['merchant boom', 0.5, 4, ['Merchants are passing through: trade is easier for a while.', 'Increase trade factor by 0.3 (before multipliers)'],
            ['trade factor: merchant boom trade factor = 0.3']],
        ['rats in storage', 0.5, 1, ['Rats got into the food stores and ate 15 units of food.'], ['food -15']],
    ])('%s, rolling %d', (name, roll, days, [flavour, ...text], effects) => {
        const game = makeFixedGame(roll);
        const result = play(game, name);
        expect(result.text).toEqual([flavour, header(name, days, text.length > 0), ...text]);
        expect(result.effects).toEqual(effects);
        expect(result.days).toBe(days);
    });

    test.each([[0.01, 'A fire broke out in the farm: size 4 → 3.'], [0.9, 'A fire broke out in the library: it burned down (size 1 → 0).']])(
        'a fire says which building burned, rolling %d', (roll, text) => {
            const game = makeFixedGame(roll);
            expect(fireEvent(game, 'fire!').getText()[0]).toBe(text);
        });

    test('the message log lists the jobs lost in a fire: where the building got smaller, and where there were fewer people than workers', () => {
        const game = makeFixedGame(0.9); // Burns the library and kills 2, see above
        const [settlement] = game.settlements;
        const library = settlement.getBuildingByName(Library.name);
        settlement.addWorkersToBuilding(library, 1 - library.filledJobs.currentValue);
        settlement.addWorkersToBuilding(settlement.getBuildingByName(IronMine.name), settlement.unemployed.currentValue); // Nobody unemployed
        expect([library.filledJobs.currentValue, settlement.unemployed.currentValue]).toEqual([1, 0]);
        const logged = game.messageLog.length;
        fireEvent(game, 'fire!');
        expect(library.filledJobs.currentValue).toBe(0);
        // The library worker lost the job, and was the first to die. The second was one more worker than people
        expect(game.messageLog.slice(logged).map(({ text }) => text)).toEqual([
            expect.stringMatching(new RegExp(`^2 workers of ${settlement.name} lost their jobs: 1 at the library, as it got smaller; 1 at the [^,]+, as there are fewer people than workers\\.$`)),
        ]);
    });

    test('a fire names the building as the player sees it', () => {
        // Seen in a play test: "Decrease size of Mud Huts by 2", when they were Wooden Huts
        const game = makeFixedGame(0.2); // Burns the homes, see above
        const [settlement] = game.settlements;
        const housing = settlement.getBuildingByName(Housing.name);
        housing.upgrade(settlement.resourceStorages, true);
        expect(fireEvent(game, 'fire!').getText()).toContain('Decrease size of Wooden Huts by 3');
    });

    test('the text counts down the days that are left', () => {
        // Seen in a play test: "lasts 6 days", three days later
        const game = makeFixedGame(0.5);
        const event = fireEvent(game, 'warm spell');
        expect(event.getText()[0]).toBe(header('warm spell', 6, true));
        tick(game, 3);
        expect(event.getText()[0]).toBe(header('warm spell', 3, true));
        tick(game, 2);
        expect(event.getText()[0]).toBe(header('warm spell', 1, true));
        tick(game, 1);
        expect(event.isActive()).toBe(false);
        expect(event.getText()[0]).toBe('Event warm spell is over and had following effects:');
    });

    test('a shorter duration is rounded to whole days, and counts down', () => {
        const game = makeFixedGame(0.5);
        const event = fireEvent(game, 'pestilence');
        choose(event, 'Quarantine the sick'); // 6 days × 0.85 = 5.1, so it ends after 5 days
        expect(event.getText()[1]).toBe(header('pestilence', 5, true));
        tick(game, 4);
        expect(event.getText()[1]).toBe(header('pestilence', 1, true));
        tick(game, 1);
        expect(event.isActive()).toBe(false);
    });

    test('rats only come when there is enough food that they eat some of it', () => {
        // Seen in a play test: "ate 0 units of food", which stopped the clock for nothing
        const game = makeFixedGame(0.5);
        const [settlement] = game.settlements;
        const rats = getEvent(game, 'rats in storage');
        const food = getStorage(settlement, Resources.food).amount;
        food.setNewBaseValue(4.9, 'test');
        expect(rats.canFire(settlement)).toBe(false);
        food.setNewBaseValue(5, 'test');
        expect(rats.canFire(settlement)).toBe(true);
        Math.random.mockReturnValue(0);
        fireEvent(game, 'rats in storage');
        expect(rats.getText()[0]).toBe('Rats got into the food stores and ate 1 units of food.');
    });
});

describe('what a choice does', () => {
    const NO_ROLL = 0.5;
    const WOLVES_BANNED = 'This event cannot fire for another 144 days';
    // [event, choice, roll, what it says once it is chosen, effects, length of the event]
    test.each([
        ['crop blight', 'Wait it out', NO_ROLL, [], [], 6],
        ['crop blight', 'Destroy some fields to limit the damage', NO_ROLL,
            ['Decrease size of farm by 1', 'Decrease event duration by 50%'], ['buildings -1'], 3],
        ['iron mine shaft collapse', 'Destroy the dangerous shafts', NO_ROLL, ['Decrease size of iron mine by 4'], ['buildings -4'], 1],
        ['iron mine shaft collapse', 'Do nothing', NO_ROLL, ['Decrease happiness by 0.05 (before multipliers) for up to 18 days'],
            ['happiness: dissapointed at response to mine collapse = -0.05'], 1],
        ['pestilence', 'Do nothing', NO_ROLL, ['Decrease health by 30%'], ['health: pestilence spreading = 0.7'], 6],
        ['pestilence', 'Quarantine the sick', NO_ROLL,
            ['Decrease productivity by 10%', 'Decrease health by 15%', 'Decrease event duration by 15%'],
            ['health: pestilence slightly spreading = 0.85', 'productivity: the sick are quarantined = 0.9'], 5],
        ['pestilence', 'Quarantine the sick and their families', NO_ROLL, ['Decrease productivity by 30%', 'Decrease event duration by 50%'],
            ['productivity: the sick & their family quarantined = 0.7'], 3],
        ['wolf attack', 'Do nothing', NO_ROLL, ['Decrease happiness by 0.05 (before multipliers) for up to 12 days'],
            ['happiness: did nothing about wolf attack = -0.05'], 1],
        ['wolf attack', 'Hunt the wolves down', 0.1, ['Rolled major success', WOLVES_BANNED], [], 1],
        ['wolf attack', 'Hunt the wolves down', 0.5, ['Rolled success', WOLVES_BANNED], [], 1],
        ['wolf attack', 'Hunt the wolves down', 0.99, ['Rolled failure', 'No effect'], [], 1],
        ['wolf attack', 'Hunt the wolves down', 0.65, ['Rolled major failure', 'Decrease population of the settlement by 1'], ['population -1'], 1],
        ['court intrigue', 'Do nothing', NO_ROLL, ['Decrease productivity by 2% for up to 240 days'],
            ['productivity: nobles acquired more power during court intrigue = 0.98'], 1],
        ['court intrigue', 'Negotiate with them', 0.05,
            ['Rolled major success', 'This event cannot fire for another 84 days', 'Increase local legitimacy by 0.1 (before multipliers) for up to 180 days'],
            ['legitimacy: consolidated power during court intrigue = 0.1'], 1],
        ['court intrigue', 'Negotiate with them', 0.25,
            ['Rolled success', 'This event cannot fire for another 84 days', 'Increase local legitimacy by 0.05 (before multipliers) for up to 180 days'],
            ['legitimacy: negotiated with nobles during court intrigue = 0.05'], 1],
        ['court intrigue', 'Negotiate with them', 0.99, ['Rolled failure', 'No effect'], [], 1],
        ['court intrigue', 'Negotiate with them', 0.56,
            ['Rolled major failure', 'Decrease local legitimacy by 0.05 (before multipliers) for up to 60 days', 'Decrease productivity by 4% for up to 120 days'],
            ['legitimacy: nobles acquire a lot more power during court intrigue = -0.05',
                'productivity: nobles acquire a lot more power during court intrigue = 0.96'], 1],
        ['court intrigue', 'Use the law to outmanoeuvre them', 0.05,
            ['Rolled major success', 'This event cannot fire for another 210 days', 'Increase local legitimacy by 0.1 (before multipliers) for up to 180 days'],
            ['legitimacy: majorly outmanoeuvred the nobles during court intrigue = 0.1'], 1],
        ['court intrigue', 'Use the law to outmanoeuvre them', 0.25,
            ['Rolled success', 'This event cannot fire for another 126 days', 'Increase local legitimacy by 0.05 (before multipliers) for up to 180 days'],
            ['legitimacy: outmanoeuvred the nobles during court intrigue = 0.05'], 1],
        ['court intrigue', 'Use the law to outmanoeuvre them', 0.99, ['Rolled failure', 'No effect'], [], 1],
        ['court intrigue', 'Use the law to outmanoeuvre them', 0.4,
            ['Rolled major failure', 'Decrease local legitimacy by 0.02 (before multipliers) for up to 60 days'],
            ['legitimacy: outmanoeuvred by the nobles during court intrigue = -0.02'], 1],
        ['rats in storage', 'Acknowledge', NO_ROLL, [], [], 1],
        ['nomads arrive', 'Take them in (+6 population)', NO_ROLL,
            ['Increase population of the settlement by 6', 'Decrease happiness by 0.05 (before multipliers) for up to 3 days', 'Decrease local legitimacy by 0.03 (before multipliers) for up to 2 days'],
            ['happiness: disruption from nomads = -0.05', 'legitimacy: nobles unhappy about nomads = -0.03', 'population 6'], 1],
        ['nomads arrive', 'Send them away', NO_ROLL, [], [], 1],
        ['bandit raid', 'Pay tribute (costs 48 gold)', NO_ROLL, ['Decrease local legitimacy by 0.05 (before multipliers) for up to 48 days'],
            ['legitimacy: seen as weak for paying tribute = -0.05', 'gold -48'], 1],
        ['bandit raid', 'Do nothing (they will raid)', NO_ROLL, [],
            ['happiness: mourning battle losses = -0.133', 'health: injuries from battle = -0.07', 'population -4', 'food -100', 'buildings -2'], 1],
    ])('%s: %s, rolling %d', (name, choiceName, roll, text, effects, days) => {
        const result = play(makeFixedGame(0.5), name, choiceName, roll);
        expect(result.chosen).toEqual([choiceName, ...text]);
        expect(result.choiceEffects).toEqual(effects);
        expect(result.days).toBe(days);
    });

    test('robbing the nomads gives gold, and keeps them away for two years', () => {
        const game = makeFixedGame(0.1);
        game.settlements[0].armyStrength.setNewBaseValue(100, 'test');
        const result = play(game, 'nomads arrive', 'Rob them (gain ~12 gold');
        expect(result.chosen).toEqual(['Rob them (gain ~12 gold, reduces future nomad visits)', 'Decrease local legitimacy by 0.04 (before multipliers) for up to 24 days']);
        expect(result.choiceEffects).toEqual(['legitimacy: reputation for robbing nomads = -0.04', 'gold 12']);
    });

    test.each([
        ['wolf attack', 'Hunt the wolves down', 144], ['court intrigue', 'Negotiate', 84], ['court intrigue', 'Use the law', 126], ['nomads arrive', 'Rob them', 24],
    ])('%s: %s can ban the event for a while', (name, choiceName, days) => {
        const game = makeFixedGame(0.1);
        game.settlements[0].armyStrength.setNewBaseValue(100, 'test');
        const event = fireEvent(game, name);
        event.bannedUntil = -1e9;
        Math.random.mockReturnValue(0.25); // Success, not a major one
        choose(event, choiceName);
        expect(event.bannedUntil).toBe(days);
        // ...but not if it was already banned for longer
        event.setEventBan(1);
        expect(event.bannedUntil).toBe(days);
    });

    test('a major success keeps an event away at least as long as a success', () => {
        // Seen in a play test: a major success of "Negotiate" in the court intrigue had no ban, a success one of 84 days
        const game = makeFixedGame(0.1);
        game.settlements[0].armyStrength.setNewBaseValue(100, 'test');
        const getBan = effects => Math.max(0, ...effects.filter(effect => effect instanceof TemporaryEventDisabled).map(effect => effect.amount));
        const choices = game.settlements[0].settlementEvents.flatMap(event => {
            fireEvent(game, event.name);
            return event.getEventChoices().filter(choice => choice instanceof ProbabilisticEventChoice).map(choice => [event.name, choice]);
        });
        expect(choices.length).toBeGreaterThanOrEqual(3); // The wolves, and two in the court intrigue
        choices.forEach(([name, choice]) => {
            const majorSuccessBan = getBan(choice.majorSuccessEffects || choice.successEffects);
            expect([name, choice.name, majorSuccessBan]).toEqual([name, choice.name, Math.max(majorSuccessBan, getBan(choice.successEffects))]);
        });
    });
});

const ALL_EVENT_NAMES = ['crop blight', 'local miracle', 'iron mine shaft collapse', 'fire!', 'pestilence', 'wolf attack', 'court intrigue', 'warm spell',
    'merchant boom', 'hunting game surplus', 'dry hunting lands', 'blizzard', 'rats in storage', 'nomads arrive', 'bandit raid'];

test('these are all the events there are', () => {
    const game = makeGame();
    expect(game.settlements.map(settlement => settlement.settlementEvents.map(event => event.name))).toEqual([ALL_EVENT_NAMES, []]);
});

test.each(ALL_EVENT_NAMES)('%s can happen again with the same effects', name => {
    const game = makeFixedGame(0.5);
    const getModifiers = ({ effects, chosen, choiceEffects = [] }) => [effects, chosen && chosen.length, choiceEffects]
        // Gold too: the tribute of a bandit raid follows the population, which changes from day 2 on (question 73)
        .flat().filter(effect => !/^(population|food|buildings|gold)/.test(effect)).map(effect => String(effect).split(' = ')[0]);
    const first = play(game, name);
    Math.random.mockReturnValue(0.5);
    expect(getModifiers(play(game, name))).toEqual(getModifiers(first));
});

test.each([['hunting game surplus', 'dry hunting lands'], ['dry hunting lands', 'hunting game surplus']])('while %s lasts, %s can\'t start (question 85)', (name, opposite) => {
    const game = makeFixedGame(0.5);
    const other = getEvent(game, opposite);
    other.bannedUntil = -1e9; // The test game bans all events
    const event = fireEvent(game, name);
    const tryToStart = () => {
        other.lastChecked = game.gameClock.currentValue;
        const shouldFire = jest.spyOn(other, 'eventShouldFire').mockReturnValue(true);
        other.triggerChecks();
        shouldFire.mockRestore();
    };
    while (event.isActive()) {
        tryToStart();
        expect(other.isActive()).toBe(false);
        tick(game, 1);
    }
    tryToStart();
    expect(other.isActive()).toBe(false); // Not on the day that it ends, as a ban ends after its last day
    tick(game, 1);
    tryToStart();
    expect(other.isActive()).toBe(true); // From the next day on, the other one can start
});

describe('when events happen', () => {
    test.each([
        ['crop blight', 0.2], ['local miracle', 0.25], ['iron mine shaft collapse', 0.2], ['fire!', 0.25], ['pestilence', 0.25], ['wolf attack', 0.25],
        ['court intrigue', 0.35], ['warm spell', 0.3], ['merchant boom', 0.25], ['hunting game surplus', 0.3], ['dry hunting lands', 0.25],
        ['rats in storage', 0.2], ['nomads arrive', 0.25], ['bandit raid', 0.3],
    ])('%s has a chance of %d', (name, chance) => {
        const game = makeFixedGame(0.5);
        const event = getEvent(game, name);
        Math.random.mockReturnValue(chance - 0.001);
        expect(event.eventShouldFire()).toBe(true);
        Math.random.mockReturnValue(chance);
        expect(event.eventShouldFire()).toBe(false);
    });

    test('blizzards only happen in winter', () => {
        const game = makeFixedGame(0.199);
        const winterDays = [];
        for (let day = 1; day <= 12; day++) {
            tick(game, 1);
            if (getEvent(game, 'blizzard').eventShouldFire()) winterDays.push(day);
        }
        expect(winterDays).toEqual([9, 10, 11]);
        tick(game, 9);
        Math.random.mockReturnValue(0.2);
        expect(getEvent(game, 'blizzard').eventShouldFire()).toBe(false);
    });

    test('a mine can only collapse if there is one', () => {
        const game = makeFixedGame(0);
        game.settlements[0].getBuildingByName(IronMine.name).forceNewSize(0);
        expect(getEvent(game, 'iron mine shaft collapse').eventShouldFire()).toBe(false);
    });

    test('an event is only checked every so often, and not while it is banned', () => {
        const game = makeFixedGame(0); // Always happens, and checkEvery is as low as it can be
        const event = getEvent(game, 'merchant boom');
        event.lastChecked = 0;
        event.checkEvery = 7;
        event.bannedUntil = -1e9;
        tick(game, 6);
        expect(event.isActive()).toBe(false);
        tick(game, 1);
        expect(event.isActive()).toBe(true);
        expect(Math.round(event.checkEvery)).toBe(23); // 36 days - 35%
        tick(game, 4);
        expect(event.isActive()).toBe(false);
        event.bannedUntil = 30;
        tick(game, 19);
        expect(event.lastChecked).toBe(30);
        expect(event.isActive()).toBe(false);
        tick(game, 23);
        expect(event.isActive()).toBe(true);
    });

    test('a fire stops the clock, but the player can start it again without choosing anything', () => {
        const game = makeFixedGame(0.5);
        game.gameClock.startTimer();
        fireEvent(game, 'fire!');
        expect(game.gameClock.isRunning()).toBe(false);
        expect(game.gameClock.isForceStopped()).toBe(false);
    });

    test('a scenario can force events on day 1, even if they are banned', () => {
        const forced = ['CropBlight', 'WarmSpell', 'BanditRaid'];
        const game = makeGame({ forceEventsOnDayOne: forced, eventBanUntilDay: null });
        // A high roll: no other event happens by chance on day 1 as well
        const random = jest.spyOn(Math, "random").mockReturnValue(0.999);
        tick(game, 1);
        const active = game.settlements[0].settlementEvents.filter(event => event.isActive());
        expect(active.map(event => event.constructor.name)).toEqual(forced);
        expect(active.every(event => !event.read && event.lastTriggered === 1)).toBe(true);
        expect(game.gameClock.forceStops).toEqual(['Event: crop blight', 'Event: bandit raid']);
        choose(active[0], 'Wait it out');
        tick(game, 1);
        expect(game.gameClock.currentValue).toBe(1); // The bandits are still waiting for an answer
        choose(active[2], 'Pay tribute');
        tick(game, 1);
        expect(game.gameClock.currentValue).toBe(2);
        random.mockRestore();
    });
});

describe('what the player does before choosing counts', () => {
    test('soldiers who are armed when the nomads are already there can rob them', () => {
        const game = makeFixedGame(0.1);
        const [settlement] = game.settlements;
        const event = fireEvent(game, 'nomads arrive');
        const canRob = () => event.getEventChoices().some(choice => choice.name.startsWith('Rob them'));
        expect(canRob()).toBe(false);
        getStorage(settlement, Resources.ironWeaponry).amount.setNewBaseValue(20, 'test');
        settlement.armSoldiers(Resources.ironSpears, 20);
        expect(canRob()).toBe(true);
        settlement.disarmSoldiers(Resources.ironSpears, 20);
        expect(canRob()).toBe(false);
    });

    test('the chance of success follows the skills of the leader', () => {
        const game = makeFixedGame(0.5);
        const { strategy } = game.settlements[0].leader;
        const event = fireEvent(game, 'wolf attack');
        const hunt = event.getEventChoices()[1];
        expect(hunt.getText()).toEqual(['Hunt the wolves down',
            'There is a 40.2% chance of success, which gives the following effects:', 'This event cannot fire for another 144 days', '',
            'There is a 19.8% chance of major success, which does the same as a success', '',
            'There is a 26.8% chance of failure, which has no effect', '',
            'There is a 13.2% chance of major failure, which gives the following effects:', 'Decrease population of the settlement by 1']);
        strategy.setNewBaseValue(0.6, 'test');
        expect(hunt.getText()[1]).toContain('53.6%');
        Math.random.mockReturnValue(0.79);
        event.applyChoice(hunt);
        expect(event.appliedChoice.getText()).toContain('Rolled success');
    });

    test('a choice with a chance names every result it can have, and their chances add up to 100%', () => {
        // Seen in a play test: the wolves said nothing about a failure, and "Rolled major success" was not one of the results listed
        const game = makeFixedGame(0.5);
        game.settlements[0].settlementEvents.forEach(event => {
            fireEvent(game, event.name);
            event.getEventChoices().filter(choice => choice instanceof ProbabilisticEventChoice).forEach(choice => {
                const lines = choice.getText().filter(line => /chance of/.test(line));
                expect(lines.map(line => line.match(/chance of ([a-z ]+)/)[1])).toEqual(['success', 'major success', 'failure', 'major failure']);
                const total = lines.reduce((sum, line) => sum + Number(line.match(/([\d.]+)% chance/)[1]), 0);
                expect(total).toBeCloseTo(100, 0);
            });
        });
    });

    test('the tribute follows the population', () => {
        const game = makeFixedGame(0.5);
        const event = fireEvent(game, 'bandit raid');
        game.settlements[0].populationSizeInternal.setNewBaseValue(40, 'test');
        choose(event, 'Pay tribute (costs 32 gold)');
        expect(game.treasury.baseValue).toBe(100 - 32);
    });
});

test('an event that is over leaves no subscriptions behind', () => {
    const game = makeFixedGame(0.5);
    const { strategy, diplomacy, administration } = game.settlements[0].leader;
    const count = () => [strategy, diplomacy, administration].map(skill => skill.subscriptions.length);
    const before = count();
    for (const name of ['wolf attack', 'court intrigue']) {
        const event = fireEvent(game, name);
        for (let i = 0; i < 10; i++) event.getEventChoices().forEach(choice => choice.getText()); // Like the renders of the pop-up
        choose(event, 'Do nothing');
        tick(game, 1);
        expect(event.isActive()).toBe(false);
    }
    expect(count()).toEqual(before);
});
