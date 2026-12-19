/**
 * game.test.js
 *
 * Messages, losing the game, the first day, and every field of a scenario. Events that a scenario forces on day 1 are
 * in events/events.test.js.
 */

import { getAllowedReligions, TrinketTraits } from './character';
import { BanditRaid } from './events';
import Game from './game';
import { DIFFICULTY_PRESETS, DIFFICULTY_SLIDER_LIMITS, SCENARIO_LIST, SCENARIOS, TERRAIN_OPTIONS, TUTORIAL_STARTING_RATION } from './scenarios';
import { Farm, Housing, Library, Quarry } from './settlement/building';
import { Resources } from './settlement/resource';
import { UnlockBuildingBonus, UnlockBuildingUpgradeBonus } from './settlement/bonus';
import { updateWarnings } from './warnings';
import { Logger } from './logger';
import HUD, { daysUntilRunsOut, getStockCountdowns } from './hud';
import { addition, VariableModifier } from './UIUtils';
import { readScreen } from '../cli/screens';
import * as terrains from './settlement/terrain';
import { setUpEnvironment, setValue, withSeededRandom } from './settlement/resourceTestHelpers';

setUpEnvironment();

/** Games with the same seed differ only by their scenario */
const makeGame = (scenario = {}, seed = 1) => withSeededRandom(seed, () => new Game({ id: 'test', skipTraitSelection: true, eventBanUntilDay: 1e9, ...scenario }));
const tick = (game, days = 1) => withSeededRandom(game.gameClock.currentValue, () => {
    for (let i = 0; i < days; i++) game.gameClock.forceTick();
});
const getStock = ({ settlements: [settlement] }, resource) => settlement.resourceStorages.find(storage => storage.resource === resource).amount;
const getBuilding = ({ settlements: [settlement] }, Building) => settlement.getBuildingByName(Building.name);

describe('Messages', () => {
    test('are read one by one in order, and stay in the log with their day', () => {
        const game = makeGame();
        game.addGameMessage('first');
        tick(game);
        game.gameMessages = game.gameMessages.filter(message => message === 'first'); // Not that of the harvest
        game.addGameMessage('second');
        expect(game.gameMessages).toEqual(['first', 'second']);
        game.messageRead();
        expect(game.gameMessages).toEqual(['second']);
        game.messageRead();
        game.messageRead(); // Nothing left
        expect(game.gameMessages).toEqual([]);
        expect(game.messageLog).toEqual(expect.arrayContaining([{ text: 'first', day: 0 }, { text: 'second', day: 1 }]));
    });

    test('a warning that is gone before it was read is taken back, and comes again if the warning does', () => {
        const game = makeGame();
        game.gameMessages = [];
        const [settlement] = game.settlements;
        const farm = getBuilding(game, Farm);
        settlement.addWorkersToBuilding(farm, -3);
        updateWarnings(game);
        expect(game.gameMessages).toEqual([`Warning: ${settlement.name} has 3 unemployed workers.`]);
        expect(Logger.getLogger().inGameLog.map(({ message }) => message)).toContain(`Warning: ${settlement.name} has 3 unemployed workers.`);
        settlement.addWorkersToBuilding(farm, 3);
        expect(updateWarnings(game)).toEqual([]);
        expect(game.gameMessages).toEqual([]);
        // Also out of the message log, of the game and of the web game's panel (question 90)
        expect(game.messageLog.map(({ text }) => text)).not.toContain(`Warning: ${settlement.name} has 3 unemployed workers.`);
        expect(Logger.getLogger().inGameLog.map(({ message }) => message)).not.toContain(`Warning: ${settlement.name} has 3 unemployed workers.`);
        settlement.addWorkersToBuilding(farm, -1);
        updateWarnings(game);
        game.messageRead();
        settlement.addWorkersToBuilding(farm, 1);
        settlement.addWorkersToBuilding(farm, -2);
        updateWarnings(game);
        expect(game.gameMessages).toEqual([]); // Only the first time, once it has been read
        // A warning that was read stays in the log, also when its problem has gone
        expect(game.messageLog.map(({ text }) => text)).toContain(`Warning: ${settlement.name} has 1 unemployed workers.`);
    });

    test('an unread warning follows the numbers, also in the message log, so that assigning workers doesn\'t pile them up', () => {
        const game = makeGame();
        game.gameMessages = [];
        const [settlement] = game.settlements;
        const farm = getBuilding(game, Farm);
        const logged = game.messageLog.length;
        settlement.addWorkersToBuilding(farm, -2);
        updateWarnings(game);
        settlement.addWorkersToBuilding(farm, -2);
        updateWarnings(game);
        const message = `Warning: ${settlement.name} has 4 unemployed workers.`;
        expect(game.gameMessages).toEqual([message]);
        expect(game.messageLog.slice(logged).map(({ text }) => text)).toEqual([message]);
        const inPanel = Logger.getLogger().inGameLog.map(({ message }) => message); // Also in the web game's panel
        expect(inPanel).toContain(message);
        expect(inPanel).not.toContain(`Warning: ${settlement.name} has 2 unemployed workers.`);
        game.messageRead();
        settlement.addWorkersToBuilding(farm, 1);
        updateWarnings(game);
        expect(game.gameMessages).toEqual([]); // Once read, it isn't sent again
        expect(game.messageLog.slice(logged).map(({ text }) => text)).toEqual([message]);
    });

    test('a food shortage is a ration below half that the stock can\'t give, not a low ration that was chosen', () => {
        const game = makeGame();
        game.gameMessages = [];
        const [settlement] = game.settlements;
        const [food] = settlement.rationsDemanded;
        const isShortage = () => updateWarnings(game).some(({ text }) => text.includes('food shortage'));
        setValue(food, 0.4);
        expect(isShortage()).toBe(false);
        getStock(game, Resources.food).setNewBaseValue(0, 'test');
        settlement.resourceBuildings.filter(({ outputResource }) => outputResource === Resources.food).forEach(building => building.setNewFilledJobs(0));
        expect(isShortage()).toBe(true);
    });
});

describe('Countdowns of food and coal, as the gold has one (question 96)', () => {
    test.each([[10, -10, 1], [15, -10, 1], [20, -10, 2], [0.3, -0.1, 3], [5, -5, 1], [35, -1, 35], [37, -1, null], [10, 0, null], [10, 1, null], [0, -1, null]])(
        'with %d in store and %d a day, it runs out in %p days', (stock, change, days) => {
            expect(daysUntilRunsOut({ baseValue: stock, expectedChange: change })).toBe(days);
        });

    test('on the day after "runs out tomorrow", the stock no longer covers the ration; in the top bar and the command line', () => {
        const game = makeGame();
        const [settlement] = game.settlements;
        settlement.resourceBuildings.filter(({ outputResource }) => outputResource === Resources.food).forEach(building => building.setNewFilledJobs(0));
        const food = getStock(game, Resources.food);
        const need = -food.expectedChange;
        food.setNewBaseValue(need * 3.5, 'test');
        const countdown = () => getStockCountdowns(game).find(({ text }) => text.startsWith('Food'));
        expect(countdown()).toEqual({ days: 3, text: 'Food runs out in ~3 days' });
        expect(readScreen(HUD, { game, treasury: game.treasury, gameClock: game.gameClock, harvestEvent: game.harvestEvent }).text).toContain('Food runs out in ~3 days');
        const isShort = () => {
            const i = settlement.rationResources.indexOf(Resources.food);
            return settlement.rationsAchieved[i].currentValue < 0.999 * settlement.rationsDemanded[i].currentValue * settlement.idealRations[i].currentValue;
        };
        for (let day = 3; day > 1; day--) {
            expect(isShort()).toBe(false);
            tick(game);
        }
        expect(countdown().text).toBe('Food runs out tomorrow');
        expect(isShort()).toBe(false);
        tick(game);
        expect(isShort()).toBe(true);
    });

    test('no countdown for a stock that grows, nor for the goods of another faction', () => {
        const game = makeGame({ startingResources: { food: 500, coal: 500 } });
        const coal = getStock(game, Resources.coal);
        coal.addModifier(new VariableModifier({ name: 'test: a gift of coal', startingValue: 1000, type: addition }));
        expect(getStockCountdowns(game).map(({ text }) => text).filter(text => text.startsWith('Coal'))).toEqual([]);
        game.settlements[0].leader = game.settlements[1].leader;
        expect(getStockCountdowns(game)).toEqual([]);
    });
});

describe('Losing the game', () => {
    const isNotHarvest = ({ text }) => !text.includes('Harvest');

    test('losing the only settlement is told with the gold it cost, and the clock stops for good', () => {
        const game = makeGame({ legitimacyBonus: -3, startingTreasury: 1000 });
        const [settlement] = game.settlements;
        game.gameClock.startTimer();
        for (let i = 0; i < 100 && !game.isGameOver; i++) tick(game);

        expect(game.isGameOver).toBe(true);
        expect(settlement.leader).not.toBe(game.playerCharacter);
        expect(game.playerCharacter.settlements).toEqual([]);
        const rebellion = game.messageLog.find(({ text }) => text.includes('has rebelled'));
        expect(rebellion.text).toContain(settlement.name);
        const [, gold] = rebellion.text.match(/half of your gold \(([\d.]+)\)/);
        expect(Math.abs(Number(gold) - game.treasury.baseValue)).toBeLessThanOrEqual(0.051); // The player keeps the other half
        expect(game.messageLog[game.messageLog.length - 1].text).toMatch(/game over/i);
        // What the rebellion support reached, as the new leader's starts again from 0
        expect(rebellion.text).toMatch(/has rebelled \(rebellion risk \d{3,}%\)/);
        expect(game.rebellions).toEqual([expect.stringMatching(new RegExp(`^${settlement.name} rebelled on Day \\d+, \\w+, Year \\d+, when its total rebellion support had reached \\d+(\\.\\d+)? \\(rebellion risk \\d{3,}%\\)\\.$`))]);
        expect(settlement.totalRebellionSupport.currentValue).toBeLessThan(1);

        const day = game.gameClock.currentValue;
        game.gameClock.startTimer();
        jest.advanceTimersByTime(10000);
        tick(game);
        expect(game.gameClock.currentValue).toBe(day);
    });

    test('a settlement of somebody else may rebel without any message', () => {
        const game = makeGame();
        game.settlements[1].rebel();
        expect(game.messageLog.filter(isNotHarvest)).toEqual([]);
        expect(game.isGameOver).toBe(false);
    });

    test('it goes on as long as the player has another settlement', () => {
        const game = makeGame();
        const [first, second] = game.settlements;
        game.playerCharacter.addSettlement(second);
        first.rebel();
        expect(game.messageLog.filter(isNotHarvest).map(({ text }) => text)).toEqual([expect.stringContaining(first.name)]);
        expect(game.isGameOver).toBe(false);
    });
});

describe('Research of the NPCs (question 34)', () => {
    const researched = faction => Object.values(faction.researchTree).flat().filter(item => item.researched).map(item => item.name);
    const giveResearch = (settlement, amount) => setValue(settlement.resourceStorages.find(storage => storage.resource === Resources.research).amount, amount);

    test('once a year the NPC buys the cheapest research it can, and the player does not', () => {
        const game = makeGame();
        game.settlements.forEach(settlement => giveResearch(settlement, 1000));
        tick(game, 11);
        expect(researched(game.npcCharacter.faction)).toEqual([]);
        tick(game);
        expect(game.gameClock.currentValue).toBe(12);
        expect(researched(game.npcCharacter.faction)).toHaveLength(1);
        expect(researched(game.playerCharacter.faction)).toEqual([]);
    });

    test('a village of the player that rebelled researches too, for its new leader', () => {
        const game = makeGame();
        const [first] = game.settlements;
        first.rebel();
        expect(first.leader.isPlayer).toBe(false);
        game.settlements.forEach(settlement => giveResearch(settlement, 1000));
        const before = researched(first.leader.faction).length; // It keeps the research of the player
        game.researchForNPCs();
        expect(researched(first.leader.faction)).toHaveLength(before + 1);
        expect(researched(game.npcCharacter.faction)).toHaveLength(1);
        expect(researched(game.playerCharacter.faction)).toEqual([]);
    });
});

describe('The first day', () => {
    test('nobody is born or dies on day 1, however bad things are, but from day 2 on the population changes every day', () => {
        const game = makeGame({ startingResources: { [Resources.food.name]: 0 }, startingBuildingSizes: { [Housing.name]: 0 } });
        const banked = () => game.settlements.map(settlement => settlement.populationSizeInternal.baseValue);
        const [player] = game.settlements;
        const atStart = banked();
        expect(player.populationSizeInternal.currentValue).toBe(atStart[0]);
        tick(game);
        expect(banked()).toEqual(atStart);
        // Question 73: the freeze ends after day 1, so day 2 already shows what the end of day 2 will be, as on any other day
        const shown = [player.populationSizeExternal.currentValue];
        expect(player.populationSizeInternal.currentValue).toBeLessThan(atStart[0]);
        for (let day = 3; day <= 5; day++) {
            const before = player.populationSizeInternal.currentValue;
            tick(game);
            expect(player.populationSizeInternal.baseValue).toBe(before);
            shown.push(player.populationSizeExternal.currentValue);
        }
        shown.reduce((previous, today) => {
            expect(today).toBeLessThan(previous);
            return today;
        }, Math.ceil(atStart[0]));
    });

    const getMood = game => [game.settlements[0].happiness.currentValue, game.settlements[0].health.currentValue];
    const setRations = (game, amount) => game.settlements[0].rationsDemanded.forEach(ration => setValue(ration, amount));

    test('happiness and health follow every choice at once, and only slowly from day 2', () => {
        const game = makeGame(SCENARIOS.testScenario);
        const full = getMood(game);
        setRations(game, 0);
        const starving = getMood(game);
        starving.forEach((value, i) => expect(value).toBeLessThan(full[i] / 2));
        setRations(game, 1);
        tick(game);
        expect(getMood(game)).toEqual(full);

        // Day 2 (the clock at 1): a raid on day 2 used to take happiness from 0.8 to 0.01 at once
        const before = getMood(game);
        setRations(game, 0);
        getMood(game).forEach((value, i) => {
            expect(value).toBeLessThan(before[i]);
            expect(before[i] - value).toBeLessThan((full[i] - starving[i]) / 2);
        });
    });

    test('trying another ration and putting it back changes nothing: health is right at once', () => {
        const game = makeGame(SCENARIOS.testScenario);
        const before = getMood(game);
        const [food] = game.settlements[0].rationsDemanded;
        setValue(food, 0);
        setValue(food, 1);
        expect(getMood(game)).toEqual(before);
    });

    test.each([
        [37, 'Marshlands'], [37, 'Farmlands'], [37, 'Woodlands'], [10, 'Mountains'], [80, 'NoTerrain'],
    ])('trying another ration and putting it back changes nothing: a new village of %i in %s does not stay hungry', (startingPopulation, playerTerrain) => {
        // It has one day of food and coal, so the productivity that the rations of 0 took away comes back
        const scenario = { ...SCENARIOS.newGame, skipTraitSelection: true, startingPopulation, playerTerrain };
        const game = makeGame(scenario);
        const untouched = makeGame(scenario);
        setRations(game, 0);
        setRations(game, 1);
        [game, untouched].forEach(each => tick(each, 5));
        const productivity = ({ settlements: [settlement] }) => settlement.generalProductivity.currentValue;
        expect(productivity(game)).toBe(productivity(untouched));
        expect(getMood(game)).toEqual(getMood(untouched));
    });

    test('every village starts with one day of food and coal, unless the scenario says otherwise', () => {
        const game = makeGame({ startingPopulation: 52 });
        const [player, npc] = game.settlements;
        for (const settlement of [player, npc]) {
            const people = settlement.populationSizeExternal.currentValue;
            const stock = resource => settlement.resourceStorages.find(storage => storage.resource === resource).amount.baseValue;
            expect([stock(Resources.food), stock(Resources.coal)]).toEqual([people, people]); // The ideal ration is 1 each
        }
        expect(getStock(makeGame({ startingResources: { [Resources.food.name]: 3 } }), Resources.food).baseValue).toBe(3);
    });

    test.each(Object.keys(DIFFICULTY_PRESETS))('a new game of difficulty %s starts with it on every terrain, and eats fully on day 1', difficulty => {
        const { id, label, description, ...settings } = DIFFICULTY_PRESETS[difficulty];
        for (const { id: playerTerrain } of TERRAIN_OPTIONS) {
            const game = new Game({ ...SCENARIOS.newGame, ...settings, playerTerrain });
            const [player] = game.settlements;
            const people = player.populationSizeExternal.currentValue;
            expect([playerTerrain, getStock(game, Resources.food).baseValue, getStock(game, Resources.coal).baseValue]).toEqual([playerTerrain, people, people]);
            const eaten = [Resources.food, Resources.coal].map(resource => player.rationsAchieved[player.rationResources.indexOf(resource)].currentValue);
            expect([playerTerrain, eaten]).toEqual([playerTerrain, [1, 1]]);
            game.gameClock.killTimer();
        }
    });
});

describe('Scenario fields', () => {
    const expectWarning = text => expect(console.warn).toHaveBeenCalledWith(expect.stringContaining(text));

    test('population, gold, stocks and labour time are set to exactly that amount', () => {
        const startingResources = { [Resources.food.name]: 3, [Resources.iron.name]: 7, [Resources.wood.name]: 0 };
        const game = makeGame({ startingPopulation: 52, startingTreasury: 123, startingResources, startingLabourTime: 321 });
        expect(game.settlements[0].populationSizeExternal.currentValue).toBe(52);
        expect(game.treasury.baseValue).toBe(123);
        expect(getStock(game, Resources.food).baseValue).toBe(3);
        expect(getStock(game, Resources.iron).baseValue).toBe(7);
        expect(getStock(game, Resources.wood).baseValue).toBe(0);
        expect(getStock(game, Resources.labourTime).baseValue).toBe(321);
    });

    test('building sizes also open buildings that still had to be researched, and everybody gets work', () => {
        const game = makeGame({ startingBuildingSizes: { [Farm.name]: 5, [Quarry.name]: 2 } });
        expect(getBuilding(makeGame(), Quarry).unlocked).toBe(false);
        expect(getBuilding(game, Farm).size.currentValue).toBe(5);
        expect(getBuilding(game, Quarry).size.currentValue).toBe(2);
        expect(getBuilding(game, Quarry).unlocked).toBe(true);
        expect(game.settlements[0].unemployed.currentValue).toBe(0);
    });

    test('an upgrade comes with all the ones before it, for free', () => {
        const normal = getBuilding(makeGame(), Housing);
        expect(normal.upgrades.length).toBeGreaterThan(1);
        const game = makeGame({ startingBuildingUpgrades: { [Housing.name]: 1 }, startingResources: { [Resources.wood.name]: 5 } });
        const housing = getBuilding(game, Housing);
        expect(housing.currentUpgradeIndex).toBe(2);
        expect(housing.displayName || housing.name).toContain(normal.upgrades[1].newBuildingProps?.name || '');
        expect(getStock(game, Resources.wood).baseValue).toBe(5);
    });

    test('research is done for the faction and the settlement, without paying for it', () => {
        const normal = makeGame();
        const [first, second] = normal.playerCharacter.faction.researchTree.agriculture;
        const game = makeGame({ preResearched: [first.name], startingResources: { [Resources.research.name]: 5 } });
        const { faction } = game.playerCharacter;
        expect(faction.researchTree.agriculture[0].researched).toBe(true);
        expect(game.settlements[0].research.agriculture[0].researched).toBe(true);
        expect(faction.researchTree.agriculture.find(item => item.name === second.name).researched).toBe(false);
        expect(getStock(game, Resources.research).baseValue).toBe(5);
        expect(game.npcCharacter.faction.researchTree.agriculture[0].researched).toBe(false);
        expect(getBuilding(game, Farm).productivity.currentValue).toBeGreaterThan(getBuilding(normal, Farm).productivity.currentValue);
    });

    test('an army is armed from the stocks, and is not there without enough weapons', () => {
        const stock = { [Resources.ironWeaponry.name]: 20 };
        const getArmy = count => {
            const game = makeGame({ startingResources: stock, startingArmy: { [Resources.ironSpears.name]: count } });
            return [getStock(game, Resources.ironSpears).baseValue, getStock(game, Resources.ironWeaponry).baseValue, game.settlements[0].soldiers.currentValue];
        };
        const [spears, weapons, soldiers] = getArmy(4);
        expect([spears, soldiers]).toEqual([4, 4]);
        expect(weapons).toBeLessThan(20);
        expect(console.warn).not.toHaveBeenCalled();
        expect(getArmy(30)).toEqual([0, 20, 0]);
        expectWarning('armSoldiers failed');
    });

    test('traits are the given ones, or any other for groups that are not given, so that the clock can run', () => {
        const trinket = new TrinketTraits[TrinketTraits.length - 1]().name;
        const game = makeGame({ playerTraits: { trinketTrait: trinket.toUpperCase() } });
        const { traitGroups } = game.playerCharacter;
        expect(traitGroups.trinketTrait.trait.name).toBe(trinket);
        Object.values(traitGroups).forEach(({ trait }) => expect(trait).toBeTruthy());
        tick(game);
        expect(game.gameClock.currentValue).toBe(1);

        const waiting = makeGame({ skipTraitSelection: false, playerTraits: { trinketTrait: trinket } });
        tick(waiting);
        expect(waiting.gameClock.currentValue).toBe(0);
    });

    test('the religion replaces that of the culture', () => {
        const normal = makeGame().playerCharacter;
        const Other = getAllowedReligions(normal.culture).find(Religion => new Religion().name !== normal.religion.name);
        const { religion } = makeGame({ playerReligion: new Other().name }).playerCharacter;
        expect(religion.name).toBe(new Other().name);
    });

    test('the difficulty modifiers change exactly what they say', () => {
        const sizes = { startingBuildingSizes: { [Library.name]: 2 } };
        const getValues = scenario => {
            const game = makeGame({ ...sizes, ...scenario });
            const [settlement] = game.settlements;
            return {
                research: getBuilding(game, Library).productivity.currentValue, farming: getBuilding(game, Farm).productivity.currentValue,
                productivity: settlement.generalProductivity, legitimacy: game.playerCharacter.legitimacy.currentValue,
            };
        };
        const normal = getValues({});
        const toNumbers = values => ({ ...values, productivity: values.productivity.currentValue });
        expect(toNumbers(getValues({ researchRateMultiplier: null, generalProductivityBonus: null, legitimacyBonus: null }))).toEqual(toNumbers(normal));

        const learned = getValues({ researchRateMultiplier: 1.5 });
        expect(learned.research / normal.research).toBeCloseTo(1.5, 2);
        expect({ ...toNumbers(learned), research: 0 }).toEqual({ ...toNumbers(normal), research: 0 });

        const productive = getValues({ generalProductivityBonus: 1.2 });
        const getText = ({ productivity }) => productivity.explanations.map(({ text }) => text).join('\n');
        expect(getText(productive)).toMatch(/multiplied by scenario difficulty bonus: 1.2$/im);
        expect(getText(normal)).not.toContain('scenario');
        // Can be a bit more than 1.2, as people also become happier with more goods
        [productive.productivity.currentValue / normal.productivity.currentValue, productive.farming / normal.farming].forEach(ratio => {
            expect(ratio).toBeGreaterThan(1.19);
            expect(ratio).toBeLessThan(1.35);
        });
        expect(productive.legitimacy).toBe(normal.legitimacy);

        expect(getValues({ legitimacyBonus: 0.1 }).legitimacy).toBeCloseTo(normal.legitimacy + 0.1);
    });

    test('events are banned until the given day, but the bandits may have a ban of their own', () => {
        const getBans = scenario => {
            const { settlements: [{ settlementEvents }] } = makeGame({ eventBanUntilDay: null, ...scenario });
            const isRaid = event => event instanceof BanditRaid;
            return { raid: settlementEvents.find(isRaid).bannedUntil, others: settlementEvents.filter(event => !isRaid(event)).map(event => event.bannedUntil) };
        };
        const normal = getBans({});
        const grace = getBans({ eventBanUntilDay: 15 });
        grace.others.forEach((day, i) => expect(day).toBe(Math.max(15, normal.others[i])));
        expect(grace.raid).toBe(normal.raid); // Two years, so a shorter ban doesn't let them come earlier
        expect(normal.raid).toBeGreaterThan(15);
        expect(getBans({ banditRaidBanDays: 3 })).toEqual({ raid: 3, others: normal.others });
        expect(getBans({ banditRaidBanDays: 0 }).raid).toBe(0);
    });

    test('a good first harvest is neither bad nor excellent, whatever the dice say', () => {
        const getQualities = goodFirstYearHarvest => [...Array(7).keys()].map(seed => {
            const game = makeGame({ goodFirstYearHarvest }, seed);
            return game.messageLog[0].text;
        });
        expect(new Set(getQualities(true)).size).toBe(1);
        expect(new Set(getQualities(false)).size).toBeGreaterThan(1);
    });

    test('the starting rations are set as the player would set them, and the others stay full', () => {
        const getRations = game => Object.fromEntries(game.settlements[0].rationResources.map((resource, i) => [resource.name, game.settlements[0].rationsDemanded[i].currentValue]));
        const normal = getRations(makeGame());
        expect(Object.values(normal).every(ration => ration === 1)).toBe(true);
        const game = makeGame({ startingRations: { [Resources.food.name]: 0.6, [Resources.coal.name]: 0.75 } });
        expect(getRations(game)).toEqual({ ...normal, [Resources.food.name]: 0.6, [Resources.coal.name]: 0.75 });
        const [settlement] = game.settlements;
        expect(settlement.happiness.currentValue).toBeLessThan(makeGame().settlements[0].happiness.currentValue); // Day 1 follows at once
        makeGame({ startingRations: { manna: 0.5 } });
        expectWarning('manna');
    });

    test('the bandit scenario starts at the rations of the tutorial (question 69)', () => {
        expect(TUTORIAL_STARTING_RATION).toBe(0.6);
        expect(SCENARIOS.banditRaid.startingRations).toEqual({ [Resources.food.name]: 0.6, [Resources.coal.name]: 0.6 });
        expect(SCENARIOS.testScenario.startingRations).toBeUndefined();
    });

    test('an unknown name is only a warning, and the rest still happens', () => {
        const game = makeGame({
            playerTerrain: 'Desert', startingBuildingSizes: { pyramid: 1, [Farm.name]: 4 }, startingBuildingUpgrades: { sphinx: 0 },
            startingResources: { spice: 1, [Resources.iron.name]: 5 }, preResearched: ['Time travel'], startingArmy: { dragons: 1 },
            playerTraits: { fameTrait: 'Invisible' }, playerReligion: 'Jedi', legitimacyBonus: 0.5,
        });
        ['Desert', 'pyramid', 'sphinx', 'spice', 'Time travel', 'dragons', 'Invisible', 'Jedi'].forEach(expectWarning);
        expect(console.warn).toHaveBeenCalledTimes(8);
        expect(getBuilding(game, Farm).size.currentValue).toBe(4);
        expect(getStock(game, Resources.iron).baseValue).toBe(5);
        expect(game.playerCharacter.traitGroups.fameTrait.trait).toBeTruthy();
        expect(game.playerCharacter.legitimacy.currentValue).toBeGreaterThan(makeGame().playerCharacter.legitimacy.currentValue);
    });
});

describe('The scenarios and difficulties that the player can choose', () => {
    test.each(SCENARIO_LIST.map(scenario => [scenario.name, scenario]))('%s: every name in it exists, and it can be played', (_, scenario) => {
        const game = withSeededRandom(1, () => new Game(scenario));
        expect(console.warn).not.toHaveBeenCalled();
        const { settlements: [settlement], playerCharacter } = game;
        expect(settlement.populationSizeExternal.currentValue).toBe(scenario.startingPopulation);
        Object.entries(scenario.startingBuildingSizes).forEach(([name, size]) => expect(settlement.getBuildings().find(b => b.name === name).size.currentValue).toBe(size));
        Object.entries(scenario.startingArmy).forEach(([name, amount]) => expect(settlement.resourceStorages.find(s => s.resource.name === name).amount.baseValue).toBe(amount));
        Object.entries(scenario.playerTraits).forEach(([group, name]) => expect(playerCharacter.traitGroups[group].trait.name).toBe(name));
        const eventNames = settlement.settlementEvents.map(event => event.constructor.name);
        scenario.forceEventsOnDayOne.forEach(name => expect(eventNames).toContain(name));
    });

    test.each(SCENARIO_LIST.map(scenario => [scenario.name, scenario]))('%s: what it builds and upgrades is researched', (_, scenario) => {
        // Seen in a play test: the test scenario had a brewery and an apothecary, but Brewing and Apothecary were not researched
        const game = withSeededRandom(1, () => new Game(scenario));
        const [settlement] = game.settlements;
        const isUsed = bonus => {
            if (bonus instanceof UnlockBuildingBonus) return (scenario.startingBuildingSizes?.[bonus.buildingName] ?? 0) > 0;
            if (!(bonus instanceof UnlockBuildingUpgradeBonus)) return false;
            const building = settlement.getBuildingByName(bonus.buildingName);
            return building.currentUpgradeIndex > building.upgrades.findIndex(upgrade => upgrade.name === bonus.upgradeName);
        };
        const categories = Object.values(game.playerCharacter.faction.researchTree);
        const missing = categories.flat().filter(item => !item.researched && item.researchBonuses.some(isUsed));
        expect(missing.map(({ name }) => name)).toEqual([]);
        // Nor is anything researched before what comes before it
        const skipped = categories.flatMap(items => items.filter((item, i) => i > 0 && item.researched && !items[i - 1].researched));
        expect(skipped.map(({ name }) => name)).toEqual([]);
    });

    test('every terrain of the list is what the settlement gets', () => {
        const terrains = TERRAIN_OPTIONS.map(({ id, label }) => {
            const { terrain } = makeGame({ playerTerrain: id }).settlements[0];
            expect(terrain.name.toLowerCase()).toBe(label.toLowerCase());
            return terrain.name;
        });
        expect(new Set(terrains).size).toBe(terrains.length);
        expect(console.warn).not.toHaveBeenCalled();
    });

    test('a new game is the intended difficulty', () => {
        Object.keys(DIFFICULTY_SLIDER_LIMITS).forEach(key => expect([key, SCENARIOS.newGame[key]]).toEqual([key, DIFFICULTY_PRESETS.intended[key]]));
    });

    test('the sliders go from the intended to the easy difficulty, and easy is easier in everything', () => {
        const { intended, easy } = DIFFICULTY_PRESETS;
        Object.entries(DIFFICULTY_SLIDER_LIMITS).forEach(([key, limits]) => {
            const [hard, soft] = [intended, easy].map(preset => preset[key] ?? limits.nullMeaning);
            expect([key, hard]).toEqual([key, limits.default]);
            expect([key, Math.min(hard, soft), Math.max(hard, soft)]).toEqual([key, limits.min, limits.max]);
            expect([key, soft > hard]).toEqual([key, key !== 'battleCasualtyDeathRate']); // Fewer deaths are easier
            const steps = (limits.max - limits.min) / limits.step;
            expect(steps).toBeCloseTo(Math.round(steps)); // Otherwise the slider cannot reach its end
        });
    });
});

// Jest can't check a production build itself. That shortens the names of classes, except for those with a static name.
test('the classes that scenarios find by their name have a static name', () => {
    const classes = [...Object.values(terrains.Terrains),
        ...new Game().settlements[0].settlementEvents.map(event => event.constructor)];
    expect(classes.length).toBeGreaterThan(15);
    expect(classes.filter(type => !Object.keys(type).includes('name'))).toEqual([]);
});
