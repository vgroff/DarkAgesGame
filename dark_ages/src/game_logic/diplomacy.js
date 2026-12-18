/**
 * §5 Diplomacy — Resource Trade Deal
 * TradeAgreement, and which trade agreements an NPC accepts.
 * Kept in a separate file to avoid circular imports between game.js and settlement.js.
 */
import { daysInYear } from './seasons';
import { Variable, VariableModifier, addition, subtraction, multiplication } from './UIUtils';
import { roundNumber } from './utils';

const zero = new Variable({ name: 'zero', startingValue: 0 });

/**
 * A yearly resource exchange between two settlements: `fromSettlement` gives `fromAmount` of `fromResource`, and gets
 * `toAmount` of `toResource` from `toSettlement`. If either side doesn't have its goods, nothing is exchanged and the
 * agreement is cancelled. Goods that don't fit in the receiver's storage are overflow: sold up to
 * the trade limit.
 * Max 2 active agreements simultaneously (see proposeTrade in playerActions.js).
 */
export class TradeAgreement {
    constructor({ fromSettlement, toSettlement, fromResource, fromAmount, toResource, toAmount, gameClock, onCancel, onExchange }) {
        this.fromSettlement = fromSettlement;
        this.toSettlement   = toSettlement;
        this.fromResource   = fromResource;
        this.fromAmount     = fromAmount; // units per year
        this.toResource     = toResource;
        this.toAmount       = toAmount;   // units per year
        this.active         = true;
        this.onCancel       = onCancel || null;
        this.onExchange     = onExchange || null; // (agreement, { fromDidNotFit, toDidNotFit }) after each exchange
        this.gameClock      = gameClock;
        gameClock.subscribe(() => {
            if (!this.active) return false; // Unsubscribes
            if (gameClock.currentValue % daysInYear === 0) this.exchange();
        });
    }
    exchange() {
        const getStorage = (settlement, resource) => settlement.resourceStorages.find(rs => rs.resource === resource);
        const hasGoods = (settlement, resource, amount) => getStorage(settlement, resource).amount.baseValue >= amount;
        const { fromSettlement, toSettlement, fromResource, fromAmount, toResource, toAmount } = this;

        if (!hasGoods(fromSettlement, fromResource, fromAmount)) {
            this.cancel(`${fromSettlement.name} could not deliver ${fromAmount} ${fromResource.name}`);
        } else if (!hasGoods(toSettlement, toResource, toAmount)) {
            this.cancel(`${toSettlement.name} could not deliver ${toAmount} ${toResource.name}`);
        } else {
            getStorage(fromSettlement, fromResource).oneOffDemand(fromAmount, 'trade agreement');
            const toDidNotFit = getStorage(toSettlement, fromResource).deliver(fromAmount, 'trade agreement');
            getStorage(toSettlement, toResource).oneOffDemand(toAmount, 'trade agreement');
            const fromDidNotFit = getStorage(fromSettlement, toResource).deliver(toAmount, 'trade agreement');
            if (this.onExchange) this.onExchange(this, { fromDidNotFit, toDidNotFit });
        }
    }
    /** The day (of the game clock) of the next exchange: the first day of each year */
    getNextExchangeDay() {
        return (Math.floor(this.gameClock.currentValue / daysInYear) + 1) * daysInYear;
    }
    cancel(reason) {
        this.active = false;
        if (this.onCancel) this.onCancel(this, reason);
    }
}


// ─── Which trades an NPC accepts (plans/npc_trade_acceptance.md) ──────────────

const npcTerms = new WeakMap(); // NPC settlement → its Variables below. Made once, so that nothing is subscribed to twice

function getTerms(settlement) {
    if (!npcTerms.has(settlement)) {
        npcTerms.set(settlement, {
            goods: new Map(),
            worth: new Variable({ name: `worth to ${settlement.name}, per year`, startingValue: 0 }),
            cost: new Variable({ name: `cost to ${settlement.name}, per year`, startingValue: 0 }),
        });
    }
    return npcTerms.get(settlement);
}

/** The Variables that the trade window shows: worth and cost, as last judged by judgeTrade() */
export const getTradeTerms = settlement => getTerms(settlement);

/**
 * The market prices of a good. Research has no market, so its prices are made here in the same way as the market's. Nor
 * is it in idealPrices (the AI values stocks with those), so its ideal price comes from the building that makes it.
 */
function getPrices(settlement, resource) {
    const marketResource = settlement.market.find(resource);
    if (marketResource) return { ...marketResource, refresh: () => {} };
    const { marketSellPriceFactor, marketBuyPriceFactor } = settlement.market;
    const price = (kind, factor) => new Variable({ name: `${resource.name} ${kind} price`, startingValue: 0,
        modifiers: [new VariableModifier({ variable: factor, type: multiplication })] });
    const prices = { marketSellPrice: price('market sell', marketSellPriceFactor), marketBuyPrice: price('market buy', marketBuyPriceFactor) };
    const refresh = () => {
        const building = settlement.resourceBuildings.find(building => building.outputResource === resource);
        const idealPrice = building.getIdealisedPrice(settlement.localPriceModifiers);
        [prices.marketSellPrice, prices.marketBuyPrice].forEach(variable => variable.setNewBaseValue(idealPrice, `ideal price: ${roundNumber(idealPrice, 2)}`));
    };
    return { ...prices, refresh };
}

/** What a good is worth to a settlement per unit, and how much of it the settlement could give in a year */
function getGood(settlement, resource) {
    const { goods } = getTerms(settlement);
    if (!goods.has(resource)) {
        const storage = settlement.resourceStorages.find(storage => storage.resource === resource);
        const dailyChange = new Variable({ name: `${resource.name} gained per day (lost, if below 0)`, startingValue: 0, modifiers: [
            new VariableModifier({ variable: storage.supply.variable, type: addition }),
            new VariableModifier({ variable: storage.demand.variable, type: subtraction }),
        ]});
        const yearlyChange = new Variable({ name: `${resource.name} gained in a year`, startingValue: daysInYear,
            modifiers: [new VariableModifier({ variable: dailyChange, type: multiplication })] });
        yearlyChange.setNewBaseValue(daysInYear, `days in a year: ${daysInYear}`);
        const deliverable = new Variable({ name: `${resource.name} that ${settlement.name} can give in a year`, startingValue: 0, min: zero, modifiers: [
            new VariableModifier({ variable: storage.amount, type: addition }),
            new VariableModifier({ variable: yearlyChange, type: addition }),
        ]});
        const value = new Variable({ name: `value of ${resource.name} to ${settlement.name}, per unit`, startingValue: 0 });
        goods.set(resource, { dailyChange, deliverable, value, prices: getPrices(settlement, resource) });
    }
    return goods.get(resource);
}

/** `variable` = base × the modifier's Variable. Leaves them alone if they are already right, so that nothing is notified. */
function setProduct(variable, base, explanation, factor) {
    variable.setNewBaseValue(base, explanation);
    if (!variable.modifiers.length || variable.modifiers[0].variable !== factor) {
        variable.setModifiers([new VariableModifier({ variable: factor, type: multiplication })]);
    }
}

/**
 * The value of a good to the NPC: its market buy price if it is running out of it, as it would have to buy it otherwise.
 * Its market sell price if not, as that is all it would get for it. Judged without the deal.
 */
function valueGood(settlement, resource) {
    const good = getGood(settlement, resource);
    const { dailyChange, value, prices } = good;
    prices.refresh();
    const runningOut = dailyChange.currentValue < 0;
    setProduct(value, 1, { text: runningOut ? 'running out, so it would have to buy it' : 'not running out, so it could only sell it',
        variable: dailyChange, textPriority: true }, runningOut ? prices.marketBuyPrice : prices.marketSellPrice);
    return good;
}

/**
 * Updates the Variables with which the NPC judges a trade agreement: the worth to it of what it gets, the cost to it of
 * what it gives, and how much of that it can give. It accepts if worth >= cost and it can give the yearly amount.
 * Call it before showing them, not while rendering.
 */
export function judgeTrade(settlement, { offerResource, offerAmount, requestResource, requestAmount }) {
    const { worth, cost } = getTerms(settlement);
    setProduct(worth, offerAmount, `${offerResource.name} offered per year: ${offerAmount}`, valueGood(settlement, offerResource).value);
    const requested = valueGood(settlement, requestResource);
    setProduct(cost, requestAmount, `${requestResource.name} asked for per year: ${requestAmount}`, requested.value);
    return { worth, cost, deliverable: requested.deliverable };
}
