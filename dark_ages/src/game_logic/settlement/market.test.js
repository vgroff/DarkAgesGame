/**
 * market.test.js
 *
 * Buying and selling in a real settlement: prices, limits, the effect on stocks and gold, and bankruptcy.
 * How the market shares goods with everyone else is in resource.test.js, and the treasury in faction.test.js.
 */

import { demandFrom, makeVillage, nextDay, setUpEnvironment, setValue } from './resourceTestHelpers';
import { addModifier, ChangePriceBonus } from './bonus';
import { addition } from '../variable/modifier';
import { Resources } from './resource';
import { Variable } from '../UIUtils';
import { inspectVariable } from '../../playtest/tooltip';

setUpEnvironment();

/** Iron and stone are neither made nor used in this village, so only the market changes them. */
const makeTrader = ({ stock = { iron: 100 } } = {}) => {
    const village = makeVillage({ stock, freezePopulation: true });
    return { ...village, market: village.settlement.market, iron: village.marketFor(Resources.iron), population: village.settlement.populationSizeExternal };
};
const changeTradeFactor = (settlement, amount) => addModifier(settlement.tradeFactor, { startingValue: amount, type: addition });
const prices = market => market.marketResources.map(m => [m.marketSellPrice.currentValue, m.marketBuyPrice.currentValue]);

describe('Prices', () => {
    test('are positive, with the ideal price between selling and buying, however good the roads are', () => {
        const { settlement, market } = makeTrader();
        [0, 0.5, 5].forEach(amount => {
            const undo = changeTradeFactor(settlement, amount);
            market.marketResources.forEach(({ idealPrice, marketSellPrice, marketBuyPrice }) => {
                expect(marketSellPrice.currentValue).toBeGreaterThan(0);
                expect(marketSellPrice.currentValue).toBeLessThanOrEqual(idealPrice);
                expect(marketBuyPrice.currentValue).toBeGreaterThanOrEqual(idealPrice);
            });
            undo();
        });
    });

    test('get better on both sides with a higher trade factor, and go back with it', () => {
        const { settlement, market } = makeTrader();
        const before = prices(market);
        const undo = changeTradeFactor(settlement, 0.3);
        prices(market).forEach(([sell, buy], i) => {
            expect(sell).toBeGreaterThan(before[i][0]);
            expect(buy).toBeLessThan(before[i][1]);
        });
        undo();
        expect(prices(market)).toEqual(before);
    });

    test('a price change also changes what is made from it, and nothing else', () => {
        const { settlement, marketFor, market } = makeTrader();
        const before = prices(market);
        const price = resource => marketFor(resource).marketSellPrice.currentValue;
        const toBuy = marketFor(Resources.food).marketBuyPrice;
        const foodToBuy = toBuy.currentValue;
        const [food, beer, iron] = [Resources.food, Resources.beer, Resources.iron].map(price);
        const expensiveFood = new ChangePriceBonus({ resource: Resources.food, amount: 1.5 });
        settlement.activateBonus(expensiveFood);
        expect(price(Resources.food)).toBeCloseTo(1.5 * food);
        expect(toBuy.currentValue).toBeCloseTo(1.5 * foodToBuy);
        expect(price(Resources.beer)).toBeGreaterThan(beer);
        expect(price(Resources.beer)).toBeLessThan(1.5 * beer); // Most of it is the work of the brewer
        expect(price(Resources.iron)).toBe(iron);
        settlement.deactivateBonus(expensiveFood);
        expect(prices(market)).toEqual(before);
    });

    test('the price tooltips show a price change, also in what is made from it, until it ends', () => {
        const { settlement, marketFor } = makeTrader();
        const tooltip = resource => inspectVariable(marketFor(resource).marketSellPrice);
        const harvest = new ChangePriceBonus({ resource: Resources.food, amount: 1.25 });
        settlement.activateBonus(harvest);
        expect(tooltip(Resources.food)).toMatch(/Including the local price factor of food/i);
        expect(tooltip(Resources.beer)).toMatch(/Including the local price factor of food/i);
        expect(tooltip(Resources.iron)).not.toMatch(/local price factor/i);
        settlement.deactivateBonus(harvest);
        expect(tooltip(Resources.food)).not.toMatch(/local price factor/i);
    });

    test('a price change reaches the income of goods that are being sold', () => {
        const { settlement, iron, game } = makeTrader();
        setValue(iron.desiredSellProp, 0.1);
        const [income, change] = [iron.netIncome.currentValue, game.treasury.expectedChange];
        settlement.activateBonus(new ChangePriceBonus({ resource: Resources.iron, amount: 2 }));
        expect(iron.netIncome.currentValue).toBeCloseTo(2 * income);
        expect(game.treasury.expectedChange).toBeCloseTo(change + income);
    });
});

test('only what can be stored can be traded, so no houses, roads, labour or soldiers', () => {
    const { settlement, market } = makeTrader();
    const tradeable = market.marketResources.map(m => m.resource.name);
    settlement.resourceStorages.forEach(({ resource, cumulates, totalStorage }) => {
        expect([resource.name, tradeable.includes(resource.name)]).toEqual([resource.name, totalStorage.currentValue > 0]);
        if (!cumulates && !resource.name.includes('tools')) {
            expect(tradeable).not.toContain(resource.name);
        }
    });
    expect(tradeable).toEqual(expect.arrayContaining(['food', 'iron', 'bows']));
    ['labour time', 'research', 'iron spears', 'short bows'].forEach(name => expect(tradeable).not.toContain(name));
});

describe('Buying and selling', () => {
    test('buying adds goods and costs gold, every day', () => {
        const village = makeTrader();
        const { iron, population, storage, game } = village;
        const change = game.treasury.expectedChange;
        setValue(iron.buyProp, 0.1);
        const amount = 0.1 * population.currentValue;
        const cost = amount * iron.marketBuyPrice.currentValue;
        expect(iron.buyAmount.currentValue).toBeCloseTo(amount);
        expect(iron.netIncome.currentValue).toBeCloseTo(-cost);
        expect(game.treasury.expectedChange).toBeCloseTo(change - cost);
        nextDay(village);
        expect(storage(Resources.iron).amount.baseValue).toBeCloseTo(100 + amount);
        nextDay(village);
        expect(storage(Resources.iron).amount.baseValue).toBeCloseTo(100 + 2 * amount);
    });

    test('selling takes goods and brings in gold', () => {
        const village = makeTrader();
        const { iron, population, storage, game } = village;
        const change = game.treasury.expectedChange;
        setValue(iron.desiredSellProp, 0.1);
        const amount = 0.1 * population.currentValue;
        const income = amount * iron.marketSellPrice.currentValue;
        expect(iron.netIncome.currentValue).toBeCloseTo(income);
        expect(game.treasury.expectedChange).toBeCloseTo(change + income);
        nextDay(village);
        expect(storage(Resources.iron).amount.baseValue).toBeCloseTo(100 - amount);
    });

    test('only what is there can be sold, and it is only paid for that', () => {
        const { iron, population } = makeTrader({ stock: { iron: 3 } });
        setValue(iron.desiredSellProp, 0.2);
        expect(0.2 * population.currentValue).toBeGreaterThan(3);
        expect(iron.actualSellAmount.currentValue).toBeCloseTo(3);
        expect(iron.actualSellProp.currentValue).toBeCloseTo(3 / population.currentValue);
        expect(iron.netIncome.currentValue).toBeCloseTo(3 * iron.marketSellPrice.currentValue);
    });

    test('nobody eats less because food is sold', () => {
        const { settlement, marketFor, storage } = makeTrader({ stock: { food: 10 } });
        const rations = settlement.rationsAchieved[settlement.rationResources.indexOf(Resources.food)];
        const before = rations.currentValue;
        const food = marketFor(Resources.food);
        setValue(food.desiredSellProp, 10);
        expect(rations.currentValue).toBeCloseTo(before);
        expect(storage(Resources.food).amount.currentValue).toBeGreaterThanOrEqual(0);
    });

    test('the amount per person is limited by the trade factor', () => {
        const { settlement, market, iron, population } = makeTrader();
        setValue(iron.buyProp, 10);
        const limit = market.marketAmountFactor.currentValue;
        const bought = iron.buyAmount.currentValue;
        expect(bought).toBeCloseTo(limit * population.currentValue);

        const undo = changeTradeFactor(settlement, -0.1);
        expect(market.marketAmountFactor.currentValue).toBeLessThan(limit);
        expect(iron.buyAmount.currentValue).toBeCloseTo(market.marketAmountFactor.currentValue * population.currentValue);
        undo();
        expect(iron.buyAmount.currentValue).toBe(bought); // Still wants the same
    });

    test('asking for more than the limit gives the limit, and the tooltip says so', () => {
        const { market, iron } = makeTrader();
        const explain = variable => variable.abridgedExplanations.map(e => (typeof e === 'string' ? e : e.text)).join(' | ');
        market.changeTrade(iron, -1, 1);
        expect(iron.desiredSellProp.currentValue).toBe(market.marketAmountFactor.currentValue);
        expect(explain(iron.desiredSellProp)).toBe("set by player | but at most the");
        expect(iron.desiredSellProp.abridgedExplanations.some(e => e.variable === market.marketAmountFactor)).toBe(true);
        market.changeTrade(iron, -1, -0.5);
        market.changeTrade(iron, -1, 0.01); // Within the limit
        expect(explain(iron.desiredSellProp)).toBe('set by player');
        // The names say what they are: an amount per inhabitant per day
        expect(iron.desiredSellProp.name).toBe('wanted sales of iron per inhabitant per day');
        expect(iron.buyProp.name).toBe('purchases of iron per inhabitant per day');
    });

    test('some trade is possible without any roads, also when trade is worse than nothing', () => {
        const { settlement, market } = makeTrader();
        changeTradeFactor(settlement, -5);
        expect(settlement.tradeFactor.currentValue).toBe(0);
        expect(market.marketAmountFactor.currentValue).toBeGreaterThan(0);
        market.marketResources.forEach(m => expect(m.marketSellPrice.currentValue).toBeLessThan(m.marketBuyPrice.currentValue));
    });

    test('the income of the market is the sum over all resources', () => {
        const { market, marketFor } = makeTrader({ stock: { iron: 100, stone: 100 } });
        setValue(marketFor(Resources.iron).buyProp, 0.1);
        setValue(marketFor(Resources.stone).desiredSellProp, 0.2);
        const sum = market.marketResources.reduce((total, m) => total + m.netIncome.currentValue, 0);
        expect(sum).not.toBe(0);
        expect(market.netMarketIncome.currentValue).toBeCloseTo(sum);
        setValue(marketFor(Resources.iron).buyProp, 0);
        expect(market.netMarketIncome.currentValue).toBeCloseTo(marketFor(Resources.stone).netIncome.currentValue);
    });
});

test('a bankrupt faction can sell but not buy, and buys the same as before once it has recovered', () => {
    const { iron, marketFor, game } = makeTrader({ stock: { iron: 100, stone: 100 } });
    const stone = marketFor(Resources.stone);
    setValue(iron.buyProp, 0.1);
    setValue(stone.desiredSellProp, 0.1);
    const [bought, sold] = [iron.buyAmount.currentValue, stone.actualSellAmount.currentValue];
    game.playerCharacter.faction.addToTreasury(-2000, 'test');
    expect(iron.buyAmount.currentValue).toBe(0);
    expect(iron.netIncome.currentValue).toBe(0);
    expect(stone.actualSellAmount.currentValue).toBe(sold);
    game.playerCharacter.faction.addToTreasury(2000, 'test');
    expect(iron.buyAmount.currentValue).toBe(bought);
});

describe('Only what fits in the storage is bought', () => {
    /** Nobody makes or uses iron unless the test says so. `spare`: the room that is left in the storage */
    const setUp = (spare = 0) => {
        const village = makeTrader();
        const stock = () => village.storage(Resources.iron).amount;
        const room = village.storage(Resources.iron).totalStorage.currentValue;
        setValue(stock(), room - spare);
        setValue(village.iron.buyProp, 5); // Far more than fits: 40 people × the trade limit
        return { ...village, stock, room };
    };

    test('not more than there is room for, also over several days', () => {
        const village = setUp(3);
        const { iron, stock, room } = village;
        expect(iron.desiredBuyAmount.currentValue).toBeGreaterThan(3);
        expect(iron.buyAmount.currentValue).toBeCloseTo(3);
        expect(stock().currentValue).toBeCloseTo(room);
        nextDay(village);
        expect(stock().baseValue).toBeCloseTo(room);
        expect(iron.buyAmount.currentValue).toBeCloseTo(0);
        expect(iron.netIncome.currentValue).toBeCloseTo(0); // Nothing is paid for what isn't bought
    });

    test('what is used today makes room, and what is added besides the purchase takes it', () => {
        const village = setUp();
        const { iron, storage } = village;
        const user = demandFrom(storage(Resources.iron), 7);
        expect(iron.buyAmount.currentValue).toBeCloseTo(7);
        storage(Resources.iron).addSupply(new Variable({ name: 'gift', startingValue: 2 }));
        expect(iron.buyAmount.currentValue).toBeCloseTo(5);
        expect(user.received).toBeCloseTo(7);
    });

    test('a full storage that is used every day buys the same every day, and stays full', () => {
        const village = setUp();
        const { iron, storage, stock, room } = village;
        demandFrom(storage(Resources.iron), 7);
        const bought = [];
        for (let day = 0; day < 6; day++) {
            bought.push(iron.buyAmount.currentValue);
            nextDay(village);
            expect(stock().baseValue).toBeCloseTo(room);
        }
        bought.forEach(amount => expect(amount).toBeCloseTo(7));
    });

    test('the tooltip says why', () => {
        const { iron } = setUp();
        expect(iron.buyAmount.explanations.some(({ variable }) => variable === iron.wantedBuyAmount)).toBe(true);
        expect(iron.wantedBuyAmount.explanations.some(({ variable }) => variable === iron.roomToBuy)).toBe(true);
        expect(iron.roomToBuy.currentValue).toBe(0);
    });
});
