/** Breaks a game on purpose, once for each check, to show that the check reports it. */
import { Logger } from '../game_logic/logger';
import { HappinessBonus, GeneralProductivityBonus, TemporaryHappinessBonus, UnlockBuildingBonus } from '../game_logic/settlement/bonus';
import { EventChoice, TemporaryEventDisabled } from '../game_logic/events/event';
import { Variable, VariableModifier, addition, min, max } from '../game_logic/UIUtils';
import { addDisarmed, readPromisedChanges } from './changeChecks';
import { GameChecker } from './gameChecker';
import { createGame } from './randomPlayer';
import { withSeededRandom } from './seededRandom';

beforeAll(() => {
    global.URL.createObjectURL = () => 'blob:mock';
    global.URL.revokeObjectURL = () => {};
});
beforeEach(() => { ['log', 'warn'].forEach(key => jest.spyOn(console, key).mockImplementation(() => {})); });
afterEach(() => { jest.restoreAllMocks(); });

/** A game of a few days old without events, and its checker, which has already seen the problems that are normal. */
function start({ days = 2, checkScreens = false } = {}) {
    return withSeededRandom(1, () => {
        const game = createGame({ scenario: 'testScenario', changes: { legitimacyBonus: 2, eventBanUntilDay: 1e6 }, extraResources: {} });
        const checker = new GameChecker(game, { checkScreens });
        checker.checkNow();
        for (let i = 0; i < days; i++) checker.nextDay();
        const [settlement] = game.settlements;
        return {
            game, checker, settlement,
            getStorage: name => settlement.resourceStorages.find(({ resource }) => resource.name === name),
            getBuilding: name => settlement.getBuildingByName(name),
        };
    });
}
const getFound = problems => problems.map(({ check, about }) => `${check}: ${about}`);

describe('the state of the game', () => {
    const getEvents = ({ settlement }) => settlement.settlementEvents;
    test.each([
        ['bad number: happiness (currentValue)', ({ settlement }) => { settlement.happiness.currentValue = NaN; }],
        ['bad number: treasury (baseValue)', ({ game }) => { game.treasury.baseValue = Infinity; }],
        ['outdated value: buildings/farm/productivity', ({ getBuilding }) => { getBuilding('farm').productivity.currentValue *= 1.1; }],
        ['outdated value: happiness', ({ settlement }) => { settlement.happiness.currentValue += 0.05; }],
        ['out of bounds: resources/wood/amount', ({ getStorage }) => { getStorage('wood').amount.currentValue = -3; }],
        ['outdated tooltip: general productivity', ({ settlement }) => { settlement.generalProductivity.abridgedExplanations = []; }],
        ['people: population', ({ settlement }) => { settlement.populationSizeExternal.currentValue = -1; }],
        ['people: number of workers', ({ getBuilding }) => { getBuilding('farm').filledJobs.currentValue = 500; }],
        ['people: workers of the farm', ({ getBuilding }) => { getBuilding('farm').filledJobs.currentValue = 2.5; }],
        ['people: unemployed', ({ settlement }) => { settlement.unemployed.currentValue += 3; }],
        ['people: housed + homeless', ({ settlement }) => { settlement.homelessInternal.currentValue = 30; }],
        ['army: soldiers', ({ getStorage }) => { getStorage('iron spears').amount.currentValue = 300; }],
        ['army: number of iron spears', ({ getStorage }) => { getStorage('iron spears').amount.currentValue = -1; }],
        ['army: army strength', ({ settlement }) => { settlement.armyStrength.currentValue += 10; }],
        ['negative stock: food', ({ getStorage }) => { getStorage('food').amount.baseValue = -5; }],
        ['too much stock: wood', ({ getStorage }) => { getStorage('wood').amount.currentValue = 1e6; }],
        ['goods from nothing: coal', ({ getStorage }) => { getStorage('coal').demand.variable.currentValue = 1e6; }],
        ['negative production: food', ({ getStorage }) => { getStorage('food').supply.variable.currentValue = -2; }],
        ['shares of goods: food for citizens', ({ getStorage }) => {
            const { proportion, taken } = getStorage('food').demands.find(({ user }) => user.name === 'citizens');
            proportion.currentValue = 0.1;
            taken.currentValue *= 0.1;
        }],
        ['output without input: wood for the charcoal kiln', ({ getBuilding }) => { getBuilding('charcoal kiln').totalProduction.currentValue *= 2; }],
        ['input without output: wood for the charcoal kiln', ({ getBuilding }) => { getBuilding('charcoal kiln').totalProduction.currentValue *= 0.5; }],
        ['building: size of farm', ({ getBuilding }) => { getBuilding('farm').size.currentValue = 1.5; }],
        ['building: farm', ({ settlement, getBuilding }) => { settlement.resourceBuildings.push(getBuilding('farm')); }],
        ['building: destination of the output of farm', ({ getStorage, getBuilding }) => { getStorage('food').removeSupplyModifier(getBuilding('farm').totalProduction); }],
        ['building: output of farm', ({ getBuilding }) => { getBuilding('farm').filledJobs.currentValue = 0; }],
        ['prices: selling price of wood', ({ settlement }) => {
            settlement.market.marketResources.find(({ resource }) => resource.name === 'wood').marketSellPrice.currentValue = 1000;
        }],
        ['stuck clock: clock', ({ game }) => { game.gameClock.forceStopTimer('something that is already over'); }],
        ['broken text: tooltip of buildings/farm/productivity', ({ getBuilding }) => { getBuilding('farm').productivity.explanations.push({ text: 'NaN%' }); }],
        ['subscription leak: happiness', ({ settlement }) => { for (let i = 0; i < 50; i++) settlement.happiness.subscribe(() => {}); }],
        ['hidden effect: happiness', ({ settlement }) => { settlement.happiness.addModifier(new VariableModifier({ name: 'secret', startingValue: 0.01, type: addition })); }],
        ['impossible chance: text of fire!', game => {
            const event = getEvents(game).find(({ name }) => name === 'fire!');
            event.lastTriggered = 2;
            event.occurrence.choices = [new EventChoice({ name: 'There is a 120% of success' })];
        }],
        ['broken text: text of fire!', game => {
            const event = getEvents(game).find(({ name }) => name === 'fire!');
            event.lastTriggered = 2;
            event.occurrence.text = '[object Object] is on fire';
        }],
    ])('reports "%s"', (expected, breakGame) => {
        const game = start();
        breakGame(game);
        expect(getFound(game.checker.checkNow())).toContain(expected);
    });

    test('a tooltip is right when two modifiers have the same Variable and only the second does something', () => {
        // Like the freeze of the population on day 1: at most 1, and at least 1
        const { checker, settlement } = start();
        const limit = new Variable({ name: 'limit', startingValue: 100 });
        settlement.generalProductivity.addModifier(new VariableModifier({ variable: limit, type: min, customPriority: 500 }));
        settlement.generalProductivity.addModifier(new VariableModifier({ variable: limit, type: max, customPriority: 500 }));
        expect(settlement.generalProductivity.currentValue).toBe(100);
        expect(getFound(checker.checkNow())).not.toContain('outdated tooltip: general productivity');
    });
    test('the tooltip of a Variable that has not settled is not reported, like its value', () => {
        const { checker, getBuilding } = start();
        const { productivity } = getBuilding('farm');
        checker.isSettled = false;
        productivity.currentValue *= 1.05;
        productivity.abridgedExplanations = [];
        expect(getFound(checker.checkNow())).not.toContain('outdated tooltip: buildings/farm/productivity');
    });
    test('production that is too small for Variable to notice is not reported', () => {
        // E.g. 5e-15 left over before the last worker left: Variable ignores changes below 1e-8, so it doesn't go to 0
        const { checker, getBuilding } = start();
        const farm = getBuilding('farm');
        farm.setNewFilledJobs(0);
        farm.totalProduction.currentValue = 5e-15;
        expect(getFound(checker.checkNow())).not.toContain('building: output of farm');
    });
    test('a building cost paid from what is made today, which then becomes less, is owed and not "goods from nothing"', () => {
        // Build with today's labour, then move the builders away: the part that isn't made any more is owed the next day
        const { checker, settlement, getStorage, getBuilding } = start();
        const labour = getStorage('labour time');
        const builders = getBuilding('construction site');
        labour.amount.setNewBaseValue(0, 'test');
        expect(labour.amount.currentValue).toBeGreaterThan(1); // Made today
        const found = checker.act({ name: 'build', isAllowed: true, changes: { 'labour time': null } }, () => {
            labour.payToday(labour.amount.currentValue, 'build something');
            settlement.addWorkersToBuilding(builders, -builders.filledJobs.currentValue);
        });
        expect(labour.owedToday.currentValue).toBeGreaterThan(labour.supply.variable.currentValue);
        expect(getFound(found)).not.toContain('goods from nothing: labour time');
        const owed = labour.owedToday.currentValue - labour.supply.variable.currentValue;
        expect(getFound(checker.nextDay()).filter(found => found.includes('labour time'))).toEqual([]);
        expect(labour.owedToday.currentValue).toBeCloseTo(owed);
    });
    test('a building cost owed today is paid before the others get their shares, and is not "left over" (play test round 4)', () => {
        const { checker, getStorage } = start();
        const wood = getStorage('wood');
        wood.amount.setNewBaseValue(0, 'test');
        const kiln = wood.demands.find(({ user }) => user.name === 'charcoal kiln');
        const wanted = kiln.amount.currentValue;
        const owed = wood.supply.variable.currentValue - wanted / 2; // So the kiln gets half of what it wants
        const found = checker.act({ name: 'build', isAllowed: true, changes: { wood: null } }, () => wood.payToday(owed, 'build something'));
        expect(kiln.taken.currentValue).toBeCloseTo(wanted / 2);
        expect(getFound(found).filter(text => text.startsWith('shares of goods'))).toEqual([]);
    });
    test('a checker that joins a game late accepts the values that were still catching up, but not large differences (play test round 4)', () => {
        // The command line plays the game again without checks, then a new checker does the command. The checker of
        // the command before saw that the last day did not settle (e.g. the population flipping at a whole number)
        const { game, settlement } = start();
        const check = (factor, joinsLate) => {
            const strength = settlement.armyStrength.currentValue;
            settlement.armyStrength.currentValue *= factor;
            const found = getFound(new GameChecker(game, { checkScreens: false, joinsLate }).checkNow());
            settlement.armyStrength.currentValue = strength;
            return found.filter(text => text.startsWith('outdated value: army strength'));
        };
        expect(check(1.05, true)).toEqual([]);
        expect(check(1.05, false)).toHaveLength(1);
        expect(check(1.5, true)).toHaveLength(1);
    });
    test('reports a broken screen', () => {
        const { checker, game } = start({ checkScreens: true });
        game.playerCharacter.culture = null;
        expect(getFound(checker.checkNow())).toContain('broken screen: character screen of settlement 1');
    });
    test('reports broken text on a screen', () => {
        const { checker, getBuilding } = start({ checkScreens: true });
        getBuilding('farm').displayName = 'undefined hut';
        expect(getFound(checker.checkNow())).toContain('broken text: production screen of settlement 1');
    });
    test('reports a problem when it starts, and not again on every step', () => {
        const { checker, settlement } = start();
        settlement.happiness.currentValue = NaN;
        expect(checker.checkNow().length).toBeGreaterThan(0);
        expect(checker.checkNow()).toEqual([]);
    });
});

describe('a day', () => {
    /** Adds something to what the Cumulator starts the new day with. */
    const addAtNight = (variable, amount) => {
        const { setNewBaseValue } = variable;
        variable.setNewBaseValue = (value, ...args) => setNewBaseValue.call(variable, value + amount, ...args);
    };
    test.each([
        ['clock: day', ({ game }) => { game.gameClock.forceTick = () => {}; }],
        ['day change: resources/food/amount', ({ getStorage }) => { getStorage('food').amount.timer = null; getStorage('food').amount.aggregate = () => {}; }],
        ['goods conservation: food at the end of the day', ({ getStorage }) => {
            getStorage('food').amount.addModifier(new VariableModifier({ name: 'food from nothing', startingValue: 10, type: addition }));
        }],
        ['unexplained change: resources/food/amount', ({ getStorage }) => addAtNight(getStorage('food').amount, 10)],
        ['unexplained change: resources/iron/amount', ({ game, getStorage }) => {
            game.gameClock.subscribe(() => getStorage('iron').amount.setNewBaseValue(3, 'gone'), -100);
        }],
        ['unexplained change: treasury', ({ game }) => { game.gameClock.subscribe(() => game.treasury.setNewBaseValue(1e5, 'a gift'), -100); }],
        ['overflow: overflow of wood that was sold', ({ settlement, getStorage }) => {
            getStorage('wood').oneOffSupply(1e4, 'a gift');
            settlement.market.marketResources.find(({ resource }) => resource.name === 'wood').overflowSold.addModifier(new VariableModifier({ name: 'more', startingValue: 3, type: addition }));
        }],
        ['money conservation: income of treasury', ({ game, settlement }) => {
            const { treasury } = settlement.leader.faction;
            treasury.addModifier(new VariableModifier({ name: 'money from nothing', startingValue: 100, type: addition }));
        }],
        ['input without output: wood used up by the charcoal kiln at the end of the day', ({ getBuilding }) => {
            const { totalProduction } = getBuilding('charcoal kiln');
            totalProduction.addModifier(new VariableModifier({ name: 'lost', startingValue: -totalProduction.currentValue / 2, type: addition, customPriority: 1000 }));
        }],
    ])('reports "%s"', (expected, breakGame) => {
        const game = start();
        breakGame(game);
        expect(getFound(game.checker.nextDay())).toContain(expected);
    });

    test('reports an effect that lasts longer than its text says', () => {
        const { checker, settlement } = start();
        const bonus = new TemporaryHappinessBonus({ name: 'party', amount: 0.05, duration: 6 });
        bonus.getEffectText = () => 'Happiness changed by 0.05 for up to 2 days';
        checker.act({ name: 'party', isAllowed: true }, () => settlement.activateBonus(bonus));
        checker.nextDay();
        expect(getFound(checker.nextDay())).toContain('effect duration: "party" on happiness');
    });
    test('reports an effect that disappears', () => {
        const { checker, settlement } = start();
        const bonus = new HappinessBonus({ name: 'joy', amount: 1.1 });
        checker.act({ name: 'joy', isAllowed: true }, () => settlement.activateBonus(bonus));
        settlement.happiness.removeModifier(settlement.happiness.modifiers.find(({ name }) => name === 'joy'));
        expect(getFound(checker.nextDay())).toContain('effect duration: "joy" on happiness');
    });
    test('reports an event that ends too early', () => {
        const { checker, settlement } = start();
        const event = settlement.settlementEvents.find(({ name }) => name === 'warm spell');
        checker.act({ name: 'warm spell', isAllowed: true }, () => event.fire());
        checker.nextDay();
        expect(getFound(checker.act({ name: 'end it', isAllowed: true }, () => event.end()))).toContain('event duration: warm spell');
    });
    test('reports an event that happens while it is banned', () => {
        const { checker, settlement } = start();
        const event = settlement.settlementEvents.find(({ name }) => name === 'local miracle');
        checker.act({ name: 'miracle', isAllowed: true }, () => {
            event.fire();
            event.applyChoice(new EventChoice({ name: 'stop it', effects: [new TemporaryEventDisabled({ amount: 30 })] }));
        });
        while (event.isActive()) checker.nextDay();
        expect(getFound(checker.act({ name: 'again', isAllowed: true }, () => event.fire()))).toContain('event ban: local miracle');
    });
});

describe('an action', () => {
    const run = (action, breakGame) => {
        const game = start();
        return getFound(game.checker.act({ name: 'test', isAllowed: true, ...action }, () => breakGame(game)));
    };
    test('reports that a refused action changes something', () => {
        expect(run({ isAllowed: false }, ({ settlement, getBuilding }) => settlement.addWorkersToBuilding(getBuilding('farm'), -1)).join())
            .toMatch(/refused action: .* after "test"/);
    });
    test('reports that an allowed action does nothing', () => {
        expect(run({}, () => {})).toContain('action without effect: "test"');
    });
    test('reports costs that are not what the text says', () => {
        const pay = ({ getStorage }) => getStorage('stone').oneOffDemand(7, 'test');
        expect(run({ changes: { stone: -5 } }, pay)).toContain('promised cost: change of stone by "test"');
        expect(run({ changes: {} }, pay)).toContain('promised cost: change of stone by "test"');
        expect(run({ changes: { stone: -7 } }, pay).filter(text => text.startsWith('promised cost'))).toEqual([]);
    });
    test('reports errors, whether they are thrown, logged or printed', () => {
        expect(run({}, () => { throw Error('oops'); })).toContain('error: "test"');
        expect(run({}, () => Logger.error('oops'))).toContain('error: "test"');
        expect(run({}, () => console.error('oops'))).toContain('error: "test"');
    });
    test('stops and reports an endless loop of changing workers', () => {
        expect(run({}, ({ settlement, getBuilding }) => {
            for (;;) settlement.addWorkersToBuilding(getBuilding('farm'), 0);
        })).toContain('error: "test"');
    });
    test('reports an action that takes very long', () => {
        expect(run({}, () => {
            const end = performance.now() + 2100;
            while (performance.now() < end);
        })).toContain('slow: "test"');
    });
    test('reports an effect that is not as big as its text says', () => {
        expect(run({}, ({ settlement }) => {
            const bonus = new GeneralProductivityBonus({ name: 'lying', amount: 1.1 });
            bonus.getEffectText = () => 'Productivity changed by 50%';
            settlement.activateBonus(bonus);
        })).toContain('effect size: effect of "lying" on general productivity in %');
    });
    test('reports an effect on a building that does not exist', () => {
        expect(run({}, ({ settlement }) => settlement.activateBonus(new UnlockBuildingBonus({ building: 'castle' })))).toContain('effect: "Unlock castle"');
    });
    test('accepts small differences when Variables keep changing each other, but not large ones', () => {
        const changeInCircles = () => {
            const isOdd = new Variable({ name: 'is odd', startingValue: 0 });
            const flipped = new Variable({ name: 'flipped', startingValue: 1 });
            isOdd.subscribe(() => flipped.setNewBaseValue(1 - isOdd.currentValue, 'test'));
            flipped.subscribe(() => isOdd.setNewBaseValue(flipped.currentValue, 'test'));
            isOdd.setNewBaseValue(1, 'test');
        };
        const changeStrength = (game, factor) => { game.settlement.armyStrength.currentValue *= factor; };
        const getOutdated = found => found.filter(text => text.startsWith('outdated value: army strength'));
        expect(getOutdated(run({}, game => { changeInCircles(); changeStrength(game, 1.05); }))).toEqual([]);
        expect(getOutdated(run({}, game => { changeInCircles(); changeStrength(game, 1.5); }))).toHaveLength(1);
        expect(getOutdated(run({}, game => changeStrength(game, 1.05)))).toHaveLength(1);
    });
    test('reads costs and gains from texts', () => {
        expect(readPromisedChanges(['Will increase size by 1', '\nCosts 25 labour time', '\nCosts 5.5 wood, need another 3'])).toEqual({ 'labour time': -25, wood: -5.5 });
        expect(readPromisedChanges(['Need 100 stone'])).toEqual({ stone: -100 });
        expect(readPromisedChanges(['Pay tribute (costs 12 gold)'])).toEqual({ gold: -12 });
        expect(readPromisedChanges(['Rob them (gain ~10 gold, reduces future nomad visits)'])).toEqual({ gold: 10 });
        expect(readPromisedChanges(['Take them in', 'Increase population of the settlement by 3'])).toEqual({ population: 3 });
        expect(readPromisedChanges(['Decrease population of the settlement by 2'])).toEqual({ population: -2 });
    });
    test('reads soldiers that hand in their weapons from the message log', () => {
        const message = { text: '4 soldiers of Village 1 handed in their weapons (3 stone spears, 1 iron swords), as there were more soldiers than people.' };
        expect(addDisarmed({ wood: -5 }, [{ text: 'Harvest' }, message])).toEqual(
            { wood: -5, 'stone spears': -3, 'stone weaponry': 3, 'iron swords': -1, 'iron weaponry': 2 });
    });
});

test('the checks do not change how a game goes', () => {
    const play = withChecks => withSeededRandom(5, () => {
        const game = createGame({ scenario: 'testScenario', changes: { legitimacyBonus: 2 }, extraResources: {} });
        const checker = withChecks ? new GameChecker(game) : null;
        if (checker) checker.checkNow();
        const numbers = [];
        for (let day = 0; day < 15; day++) {
            game.gameClock.forceStops = [];
            if (checker) checker.nextDay();
            else game.gameClock.forceTick();
            numbers.push(game.treasury.currentValue, ...game.settlements.flatMap(settlement => (
                [settlement.happiness, settlement.populationSizeInternal, ...settlement.resourceStorages.map(({ amount }) => amount)].map(({ currentValue }) => currentValue)
            )));
        }
        return numbers;
    });
    expect(play(true)).toEqual(play(false));
}, 30000);
