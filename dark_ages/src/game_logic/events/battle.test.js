/**
 * battle.test.js
 *
 * Fights whole battles against bandits with a fixed random seed, and compares everything that the player gets to read.
 */

import Game from '../game';
import { MilitaryUnits } from '../settlement/military';
import { roundNumber } from '../utils';
import { ALL_BATTLE_MOVES } from '../playerActions';
import { describeBattleMoves } from './battle';
import { fillInVariables } from './event';

beforeAll(() => {
    global.URL.createObjectURL = () => 'blob:mock';
    global.URL.revokeObjectURL = () => {};
    jest.useFakeTimers();
});
afterAll(() => {
    jest.useRealTimers();
});
beforeEach(() => {
    ['log', 'info', 'warn', 'error'].forEach(level => jest.spyOn(console, level).mockImplementation(() => {}));
});
afterEach(() => {
    jest.restoreAllMocks();
});

/** Starts a battle with these soldiers, e.g. {'iron spears': 10}. From then on the dice are rolled with `seed`. */
function startBattle(soldiers, seed) {
    const game = new Game({ id: 'battleTest', startingPopulation: 60, skipTraitSelection: true, legitimacyBonus: 2, eventBanUntilDay: 1e9 });
    const [settlement] = game.settlements;
    settlement.leader.strategy.setModifiers([]);
    settlement.leader.strategy.setNewBaseValue(0.4, 'test');
    for (const { resource, amount } of settlement.resourceStorages) {
        if (MilitaryUnits.allUnitNames.includes(resource.name)) amount.setNewBaseValue(soldiers[resource.name] || 0, 'test');
    }
    let state = seed;
    jest.spyOn(Math, 'random').mockImplementation(() => {
        state = (state * 16807) % 2147483647;
        return state / 2147483647;
    });
    const event = settlement.settlementEvents.find(({ name }) => name === 'bandit raid');
    event.fire();
    event.applyChoice(event.getEventChoices().find(choice => choice.name === 'Fight them off'));
    return { game, event, settlement };
}

const getBattle = event => event.occurrence.battle;
const getUnits = settlement => MilitaryUnits.allUnitNames.map(name => [name, settlement.resourceStorages.find(({ resource }) => resource.name === name).amount.baseValue])
    .filter(([, count]) => count > 0);

/** The log as the player sees it, with the numbers filled in. */
const readLog = event => getBattle(event).log.map(({ text, vars }) => text.replace(/\{(\w+)\}/g, (_, key) => roundNumber(vars[key].currentValue, vars[key].displayRound)));

const readArmy = ({ bows, melee, totalStrength }) =>
    ({ bow: [bows.count, roundNumber(bows.strength.currentValue, 2)], melee: [melee.count, roundNumber(melee.strength.currentValue, 2)], total: roundNumber(totalStrength.currentValue, 2) });

const repeat = (action, times) => Array(times).fill(action);

/** Takes these actions, or fewer if the battle is over before that. */
function fight(event, actions) {
    for (const action of actions) {
        if (!getBattle(event).ended) event.advanceBattle(action);
    }
}

test('the armies: the weapons of the player, against bandits who are adapted to the size of the settlement', () => {
    const { event } = startBattle({ 'steel long swords': 4, 'iron swords': 3, 'war bows': 4, 'long bows': 2 }, 3);
    const { playerArmy, enemyArmy, groundAdvantage } = getBattle(event);
    // Strategy 0.4 makes the army weaker: × 0.9
    expect(readArmy(playerArmy)).toEqual({ bow: [6, 16.25], melee: [7, 40.99], total: 57.24 });
    // 9 for the 60 people, and 0.25 × 57.24^0.75 = 5.2 for the army
    expect(readArmy(enemyArmy)).toEqual({ bow: [4, 4.8], melee: [10, 12], total: 16.8 });
    expect(enemyArmy.strategySkill.currentValue).toBeCloseTo(0.1);
    expect(groundAdvantage.currentValue).toBe(0);
    const getUnitNames = variable => variable.modifiers.map(modifier => modifier.name).filter(name => name.includes('each'));
    expect(getUnitNames(playerArmy.bows.strength)).toEqual(['4 war bows (×2.5 each)', '2 long bows (×4 each)']);
    expect(getUnitNames(playerArmy.melee.strength)).toEqual(['3 iron swords (×1.8 each)', '4 steel long swords (×10 each)']);
    expect(getUnitNames(enemyArmy.bows.strength)).toEqual(['4 bandit shortbowmen (×1.2 each)']);
    expect(getUnitNames(enemyArmy.melee.strength)).toEqual(['8 bandit spearmen (×1 each)', '2 bandit swordsmen (×2 each)']);
});

test('your strength at the start is the army strength of the Military tab, with the strategy of the leader (question 53)', () => {
    const { event, settlement } = startBattle({ 'iron spears': 10, 'short bows': 8 }, 1);
    const { playerArmy } = getBattle(event);
    const strategyEffect = settlement.armyStrengthStrategyModifier.variable;
    expect(strategyEffect.currentValue).toBeLessThan(1); // Strategy 0.4
    expect(playerArmy.totalStrength.currentValue).toBeCloseTo(settlement.armyStrength.currentValue, 10);
    expect(playerArmy.totalStrength.currentValue).toBeCloseTo(18 * 1.2 * strategyEffect.currentValue, 10);
    [playerArmy.bows.strength, playerArmy.melee.strength].forEach(strength =>
        expect(strength.explanations.some(({ variable }) => variable === strategyEffect)).toBe(true));
    // Once the report is closed, the battle no longer follows the leader
    const subscriptions = () => [strategyEffect, settlement.leader.strategy].map(variable => variable.subscriptions.length);
    fight(event, ['flee']);
    const during = subscriptions();
    event.closeBattleReport();
    expect(subscriptions().map((count, i) => during[i] - count)).toEqual([2, 1]);
});

test('the numbers of the log are Variables, with what they come from in their tooltips (question 63)', () => {
    const { event } = startBattle({ 'iron spears': 10, 'short bows': 8 }, 1);
    fight(event, ['skirmish', 'move_in']);
    const battle = getBattle(event);
    const { vars } = battle.log.find(({ text }) => text.startsWith('Melee round'));
    const names = variable => variable.explanations.map(explanation => typeof explanation === 'string' ? explanation : explanation.variable ? explanation.variable.name : explanation.text);
    expect(names(vars.playerAttack)).toEqual(['init base value: 0', 'your melee strength', 'your bow support (round 2)']);
    const [, bowSupport] = vars.playerAttack.modifiers.map(({ variable }) => variable);
    expect(names(bowSupport)).toEqual(['init base value: 0', 'your bow strength', 'bow effectiveness while your own infantry advances', '1 + your ground advantage']);
    expect(names(vars.enemyAttack)[2]).toBe('enemy bow support (round 2)');
    expect(names(vars.playerMeleeDead)[0]).toBe(vars.enemyAttack.name); // Your fighters fall from the enemy's attack
    // Every change of the ground advantage is in its tooltip
    expect(battle.groundAdvantage.modifiers.map(({ name }) => name)).toEqual([expect.stringMatching(/^Round 1: player rolled/)]);
});

test('a victory', () => {
    const { event, settlement } = startBattle({ 'iron spears': 10, 'short bows': 8 }, 1);
    const population = settlement.populationSizeInternal.baseValue;
    fight(event, ['skirmish', 'skirmish', 'move_in', 'manoeuvre', ...repeat('clash', 8)]);
    expect(readLog(event)).toEqual([
        'Skirmish round 1: Your general seized the high ground. GA +38% (your bow 11.9 vs enemy 2.3). 0 of your archers fell, 3 enemy archers fell.',
        'With no archers left, the enemy charges!',
        'Skirmish round 2: The enemy took the better position. GA +30% (your bow 11.3 vs enemy 0). 0 of your archers fell, 0 enemy archers fell.',
        'Your archers hold their fire as your infantry advances into the fray.',
        'Melee round 3: Your forces have the upper hand. Your archers hold their fire as your infantry advances. GA +30%. Attack: yours 13.1 vs enemy 10. 2 of your fighters fell, 3 enemy fighters fell.',
        'Your forces found a better position.',
        'Melee round 4: Your forces have the upper hand. GA +45%. Attack: yours 13.7 vs enemy 6.3. 2 of your fighters fell, 3 enemy fighters fell.',
        '⚔ The bandits flee! Victory!',
    ]);
    expect(getBattle(event)).toMatchObject({ ended: true, playerWon: true, round: 5, report: { casualties: 4, dead: 2, injured: 2, weapons: [{ name: 'iron weaponry', recovered: 1, broken: 1, didNotFit: 0 }], raidSummary: null } });
    expect(readArmy(getBattle(event).playerArmy)).toEqual({ bow: [8, 8.67], melee: [6, 6.5], total: 15.17 });
    expect(readArmy(getBattle(event).enemyArmy)).toEqual({ bow: [0, 0], melee: [2, 2.5], total: 2.5 });
    expect(getUnits(settlement)).toEqual([['iron spears', 8], ['short bows', 8]]);
    expect(settlement.populationSizeInternal.baseValue).toBeCloseTo(population - 2);
});

test('recovered weapons that do not fit in the storage are sold like other overflow, and the report says so', () => {
    const { event, settlement } = startBattle({ 'iron spears': 10, 'short bows': 8 }, 1);
    const storage = settlement.resourceStorages.find(({ resource }) => resource.name === 'iron weaponry');
    const full = storage.totalStorage.currentValue;
    storage.amount.setNewBaseValue(full, 'test');
    fight(event, ['skirmish', 'skirmish', 'move_in', 'manoeuvre', ...repeat('clash', 8)]);
    expect(getBattle(event).report.weapons).toEqual([{ name: 'iron weaponry', recovered: 1, broken: 1, didNotFit: 1 }]);
    expect(storage.amount.baseValue).toBe(full);
    const { overflowSold, overflowLost } = settlement.market.marketResources.find(({ resource }) => resource === storage.resource);
    expect(overflowSold.currentValue + overflowLost.currentValue).toBeCloseTo(1);
});

test('a defeat with only melee soldiers', () => {
    const { event, settlement } = startBattle({ 'stone spears': 12 }, 4);
    const population = settlement.populationSizeInternal.baseValue;
    fight(event, ['skirmish', 'move_in', ...repeat('clash', 9)]);
    expect(readLog(event)).toEqual([
        'Skirmish round 1: The enemy took the better position. GA -45% (your bow 0 vs enemy 5.2). 0 of your archers fell, 0 enemy archers fell.',
        'Your infantry advances into the fray.', // It has no archers
        'Melee round 2: The enemy is pressing hard. Your infantry advances. GA -45%. Attack: yours 6.5 vs enemy 10.6. 2 of your fighters fell, 1 enemy fighters fell.',
        'Melee round 3: The enemy is pressing hard. GA -45%. Attack: yours 5.4 vs enemy 8.9. 2 of your fighters fell, 1 enemy fighters fell.',
        'Melee round 4: The enemy is pressing hard. GA -45%. Attack: yours 4.3 vs enemy 7.8. 2 of your fighters fell, 2 enemy fighters fell.',
        'Melee round 5: The enemy is pressing hard. GA -45%. Attack: yours 3.3 vs enemy 5.5. 2 of your fighters fell, 0 enemy fighters fell.',
        'Melee round 6: The enemy is pressing hard. GA -45%. Attack: yours 2.2 vs enemy 5.5. 1 of your fighters fell, 1 enemy fighters fell.',
        'Melee round 7: The enemy is pressing hard. GA -45%. Attack: yours 1.6 vs enemy 4.4. 1 of your fighters fell, 0 enemy fighters fell.',
        'Melee round 8: The enemy is pressing hard. GA -45%. Attack: yours 1.1 vs enemy 4.4. 1 of your fighters fell, 1 enemy fighters fell.',
        '💀 The battle drags on — your forces are exhausted and retreat.',
    ]);
    expect(getBattle(event)).toMatchObject({ ended: true, playerWon: false, playerFled: false,
        report: { casualties: 11, dead: 4, injured: 7, weapons: [], raidSummary: { buildingsDestroyed: ["lumberjack's hut damaged (size 2 → 1)", 'hunting cabin destroyed', 'Mud Huts damaged (size 4 → 3)'], civilianDeaths: 3 } } });
    expect(getUnits(settlement)).toEqual([['stone spears', 8]]);
    expect(settlement.populationSizeInternal.baseValue).toBeCloseTo(population - 4 - 3);
});

test('only archers: nobody protects them in the melee', () => {
    const { event } = startBattle({ 'short bows': 12 }, 7);
    fight(event, ['move_in', ...repeat('clash', 6)]);
    expect(readLog(event)).toEqual([
        'Your archers advance into the fray, with no infantry to protect them.',
        'Melee round 1: The enemy is pressing hard. Your archers advance, with no infantry to protect them. Attack: yours 2.6 vs enemy 9.8. 0 of your fighters fell, 0 enemy fighters fell. Without fighters to protect them, 2 of your archers fell.',
        'Melee round 2: The enemy is pressing hard. Attack: yours 4.3 vs enemy 9.4. 0 of your fighters fell, 1 enemy fighters fell. Without fighters to protect them, 2 of your archers fell.',
        'Melee round 3: The enemy is pressing hard. Attack: yours 3.5 vs enemy 8.3. 0 of your fighters fell, 1 enemy fighters fell. Without fighters to protect them, 2 of your archers fell.',
        'Melee round 4: The enemy is pressing hard. Attack: yours 2.6 vs enemy 7.2. 0 of your fighters fell, 1 enemy fighters fell. Without fighters to protect them, 2 of your archers fell.',
        'Melee round 5: The enemy is pressing hard. Attack: yours 1.7 vs enemy 6. 0 of your fighters fell, 0 enemy fighters fell. Without fighters to protect them, 2 of your archers fell.',
        'Melee round 6: The enemy is pressing hard. Attack: yours 0.9 vs enemy 6. 0 of your fighters fell, 0 enemy fighters fell. Without fighters to protect them, 1 of your archers fell.',
        'Melee round 7: The enemy is pressing hard. Attack: yours 0.4 vs enemy 6. 0 of your fighters fell, 1 enemy fighters fell. Without fighters to protect them, 1 of your archers fell.',
        '💀 Your forces are overwhelmed!',
    ]);
    expect(getBattle(event)).toMatchObject({ ended: true, playerWon: false, report: { casualties: 12 } });
});

test('fighters fall first, and what is left over hits the archers, in the same round and on both sides', () => {
    const troops = { 'iron spears': 3, 'short bows': 5 };
    const { event } = startBattle(troops, 1);
    const { playerArmy, enemyArmy } = getBattle(event);
    const fall = ({ bows, melee }) => [melee.fallen, bows.fallen];
    const hit = (army, attack) => {
        const battle = getBattle(event);
        battle.hit(army.melee, { currentValue: attack }, 4);
        return battle.hitUnprotectedArchers(army).currentValue;
    };
    expect(hit(playerArmy, 9)).toBe(0); // 2.25 casualties
    expect(fall(playerArmy)).toEqual([2, 0]);
    expect(hit(playerArmy, 9)).toBe(1); // 2.5 left: the last fighter, 1 archer, and half a casualty for the next round
    expect(fall(playerArmy)).toEqual([3, 1]);
    expect(hit(playerArmy, 2)).toBe(1);
    expect(hit(playerArmy, 1000)).toBe(3); // Never more than there are
    expect(fall(playerArmy)).toEqual([3, 5]);

    const numFighters = enemyArmy.melee.count;
    expect(enemyArmy.bows.count).toBeGreaterThan(1);
    expect(hit(enemyArmy, 4*(numFighters + 1))).toBe(1);
    expect(fall(enemyArmy)).toEqual([numFighters, 1]);
});

test('a strong army also defeats the enemy archers', () => {
    const { event } = startBattle({ 'steel long swords': 8 }, 3);
    fight(event, ['move_in', ...repeat('clash', 8)]);
    expect(getBattle(event)).toMatchObject({ ended: true, playerWon: true });
    expect(getBattle(event).enemyArmy.bows.fallen).toBeGreaterThan(0);
    expect(readLog(event).some(line => /\d unprotected enemy archers fell/.test(line))).toBe(true);
});

test('manoeuvres', () => {
    const { event } = startBattle({ 'iron spears': 10, 'short bows': 8 }, 5);
    const groundAdvantages = [];
    fight(event, ['skirmish', 'move_in']);
    for (const roll of [0.01, 0.39, 0.99, 0.41]) { // Major success, success, failure, major failure
        const { ended, groundAdvantage } = getBattle(event);
        if (ended) break;
        Math.random.mockReturnValue(roll);
        const before = groundAdvantage.currentValue;
        event.advanceBattle('manoeuvre');
        groundAdvantages.push(roundNumber(groundAdvantage.currentValue - before, 3));
    }
    expect(groundAdvantages).toEqual([0.25, 0.15]);
    expect(getBattle(event)).toMatchObject({ ended: true, playerWon: true });
    expect(readLog(event).filter(line => !/round|archers/.test(line)))
        .toEqual(['Your general executed a brilliant flanking move.', 'Your forces found a better position.', '⚔ The bandits are defeated! Victory!']);
});

test('without soldiers the battle is lost at once', () => {
    const { event } = startBattle({}, 1);
    fight(event, ['move_in']);
    expect(readLog(event).slice(-1)).toEqual(['💀 Your forces are overwhelmed!']);
    expect(getBattle(event)).toMatchObject({ ended: true, playerWon: false, playerFled: false, report: { raidSummary: { civilianDeaths: 4 } } });
});

test('fleeing', () => {
    const { game, event, settlement } = startBattle({ 'iron spears': 5 }, 1);
    fight(event, ['flee']);
    expect(getBattle(event)).toMatchObject({ ended: true, playerWon: false, playerFled: true, report: { casualties: 0, raidSummary: { civilianDeaths: 7 } } });
    expect(readLog(event)).toEqual([]);
    expect(getUnits(settlement)).toEqual([['iron spears', 5]]);
    const getModifiers = variable => variable.modifiers.filter(modifier => /battle|victory/.test(modifier.name)).map(modifier => modifier.name);
    expect([settlement.happiness, settlement.health, settlement.localLegitimacy].flatMap(getModifiers))
        .toEqual(['mourning battle losses', 'injuries from battle', 'fled from battle']);
    expect(game.gameClock.currentValue).toBe(0);
    event.advanceBattle('flee'); // Nothing happens, it is over
    expect(getBattle(event).report.raidSummary.civilianDeaths).toBe(7);
});

test('every move of the player is described, with the chances of now (question 86)', () => {
    const { event } = startBattle({ 'iron spears': 10 }, 3);
    const battle = getBattle(event);
    const descriptions = describeBattleMoves(battle, event.describeFleeing());
    expect(Object.keys(descriptions).sort()).toEqual([...ALL_BATTLE_MOVES].sort());
    const read = move => descriptions[move].lines.map(({ text, vars }) => fillInVariables(text, vars));
    const chance = roundNumber(battle.playerArmy.strategyChance.currentValue, 2);
    expect(read('skirmish')).toContain(`Your chance of success: ${chance}`);
    expect(read('manoeuvre')).toContain(`Chance of success: ${chance}`);
    expect(read('flee')).toEqual([event.describeFleeing()]);
});
