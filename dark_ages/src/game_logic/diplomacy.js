/**
 * §5 Diplomacy — Resource Trade Deal
 * TradeAgreement, and which trade agreements an NPC accepts.
 * Kept in a separate file to avoid circular imports between game.js and settlement.js.
 */
import { daysInYear } from './seasons';
import { Variable, VariableModifier, addition, subtraction, multiplication, scaledAddition } from './UIUtils';
import { roundNumber } from './utils';

const zero = new Variable({ name: 'zero', startingValue: 0 });

/**
 * A yearly resource exchange between two settlements: `fromSettlement` gives `fromAmount` of `fromResource`, and gets
 * `toAmount` of `toResource` from `toSettlement`. Before each delivery `toSettlement` judges the agreement again, the same
 * way as when it was proposed (`judge`), and cancels it if it no longer wants it (question 42). If either side doesn't have
 * its goods, nothing is exchanged and the agreement is cancelled. `WARNING_DAYS` before a delivery that `fromSettlement` won't
 * be able to make (stock + expected production), `onShortfall` warns once. Goods that don't fit in the receiver's storage are overflow: sold up to
 * the trade limit.
 * Max 2 active agreements simultaneously (see proposeTrade in playerActions.js).
 */
export class TradeAgreement {
    constructor({ fromSettlement, toSettlement, fromResource, fromAmount, toResource, toAmount, gameClock, onCancel, onExchange, judge, onShortfall }) {
        this.fromSettlement = fromSettlement;
        this.toSettlement   = toSettlement;
        this.fromResource   = fromResource;
        this.fromAmount     = fromAmount; // units per year
        this.toResource     = toResource;
        this.toAmount       = toAmount;   // units per year
        this.active         = true;
        this.onCancel       = onCancel || null;
        this.onExchange     = onExchange || null; // (agreement, { fromDidNotFit, toDidNotFit }) after each exchange
        this.judge          = judge || null; // agreement => why toSettlement no longer wants it, or something falsy
        this.onShortfall    = onShortfall || null; // (agreement, { expected, daysLeft }) when fromSettlement won't have enough
        this.warnedForDay   = null; // The delivery day for which onShortfall was called
        this.gameClock      = gameClock;
        gameClock.subscribe(() => {
            if (!this.active) return false; // Unsubscribes
            if (gameClock.currentValue % daysInYear === 0) this.exchange();
            else this.checkShortfall();
        });
    }
    /**
     * What fromSettlement will have of its goods on the day of the next delivery: the stock at the end of today, plus the
     * change of today for each day after it (that day's own change comes before the delivery).
     */
    getExpectedAtDelivery() {
        const { amount } = this.fromSettlement.resourceStorages.find(storage => storage.resource === this.fromResource);
        const daysLeft = this.getNextExchangeDay() - this.gameClock.currentValue;
        return { expected: amount.currentValue + (daysLeft - 1) * amount.expectedChange, daysLeft };
    }
    checkShortfall() {
        const { expected, daysLeft } = this.getExpectedAtDelivery();
        if (daysLeft > TradeAgreement.WARNING_DAYS || this.warnedForDay === this.getNextExchangeDay()) return;
        if (expected >= this.fromAmount) return;
        this.warnedForDay = this.getNextExchangeDay();
        if (this.onShortfall) this.onShortfall(this, { expected, daysLeft });
    }
    exchange() {
        const getStorage = (settlement, resource) => settlement.resourceStorages.find(rs => rs.resource === resource);
        const hasGoods = (settlement, resource, amount) => getStorage(settlement, resource).amount.baseValue >= amount;
        const { fromSettlement, toSettlement, fromResource, fromAmount, toResource, toAmount } = this;
        const refusal = this.judge && this.judge(this);

        if (refusal) {
            this.cancel(`${toSettlement.name} judged it again before the delivery, and no longer wants it. ${refusal}`);
        } else if (!hasGoods(fromSettlement, fromResource, fromAmount)) {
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
/** How many days before a delivery the player is warned that they won't have enough (question 42) */
TradeAgreement.WARNING_DAYS = 3;


// ─── Which trades an NPC accepts (plans/npc_trade_acceptance.md) ──────────────

/**
 * How much the diplomacy of the leader who proposes a deal moves the neighbour's valuations: what you offer is worth
 * (1 + scale × diplomacy) of its middle price to it, and what you ask for (1 - scale × diplomacy). The same scale as the
 * leader's diplomacy has on popular support ("Leader Diplomacy effect" in settlement.js). Question 64, decided 2026-12-18.
 */
export const DIPLOMACY_TRADE_SCALE = 0.1;

const npcTerms = new WeakMap(); // Settlement → its Variables below. Made once, so that nothing is subscribed to twice

function getTerms(settlement) {
    if (!npcTerms.has(settlement)) {
        const diplomacyEffect = new Variable({ name: `effect of diplomacy on the trade terms of ${settlement.name}`, startingValue: 0 });
        npcTerms.set(settlement, {
            goods: new Map(),
            worth: new Variable({ name: `worth to ${settlement.name}, per year`, startingValue: 0 }),
            cost: new Variable({ name: `cost to ${settlement.name}, per year`, startingValue: 0 }),
            diplomacyEffect,
            offerFactor: new Variable({ name: `share of the middle price that what you offer is worth to ${settlement.name}`, startingValue: 1,
                modifiers: [new VariableModifier({ variable: diplomacyEffect, type: addition })] }),
            requestFactor: new Variable({ name: `share of the middle price that what you ask for costs ${settlement.name}`, startingValue: 1,
                modifiers: [new VariableModifier({ variable: diplomacyEffect, type: subtraction })] }),
        });
    }
    return npcTerms.get(settlement);
}

/**
 * The Variables that the trade window shows, as last judged: worth and cost to the NPC (judgeTrade()), or, for the player's
 * own settlement, what the deal is worth to it and costs it (judgeForProposer())
 */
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

const half = new Variable({ name: 'halfway', startingValue: 0.5 });

/**
 * A good of a settlement: its value per unit (the middle price, halfway between the market's sell and buy price, question 65),
 * and how much of it the settlement could give in a year
 */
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
        const prices = getPrices(settlement, resource);
        const value = new Variable({ name: `middle price of ${resource.name} in ${settlement.name}`, startingValue: 0, modifiers: [
            new VariableModifier({ variable: prices.marketSellPrice, type: addition }),
            new VariableModifier({ variable: prices.marketBuyPrice, type: addition }),
            new VariableModifier({ variable: half, type: multiplication }),
        ]});
        goods.set(resource, { dailyChange, deliverable, value, prices });
    }
    const good = goods.get(resource);
    good.prices.refresh();
    return good;
}

/** `variable` = base × the factors. Leaves the modifiers alone if they are already right, so that nothing is notified. */
function setProduct(variable, base, explanation, factors) {
    variable.setNewBaseValue(base, explanation);
    const same = variable.modifiers.length === factors.length && factors.every((factor, i) => variable.modifiers[i].variable === factor);
    if (!same) variable.setModifiers(factors.map(factor => new VariableModifier({ variable: factor, type: multiplication })));
}

/** The diplomacy of the leader of `proposer` moves the terms of `settlement`. Rewired only if the leader changed. */
function followDiplomacy(settlement, proposer) {
    const { diplomacyEffect } = getTerms(settlement);
    const { diplomacy } = proposer.leader;
    if (!diplomacyEffect.modifiers.length || diplomacyEffect.modifiers[0].variable !== diplomacy) {
        diplomacyEffect.setModifiers([new VariableModifier({ variable: diplomacy, type: scaledAddition, scale: DIPLOMACY_TRADE_SCALE })]);
    }
}

/**
 * Updates the Variables with which the NPC judges a trade agreement: the worth to it of what it gets, the cost to it of
 * what it gives, and how much of that it can give. It accepts if worth >= cost and it can give the yearly amount.
 * Both sides are valued at the NPC's middle price (question 65), moved by the diplomacy of the proposer's leader (question 64):
 * what you offer is worth more to it, what you ask for costs it less. Also used to judge an agreement again before each delivery.
 * Call it before showing them, not while rendering.
 * @param proposer the settlement that proposes the deal (the player's)
 */
export function judgeTrade(settlement, { proposer, offerResource, offerAmount, requestResource, requestAmount }) {
    const { worth, cost, offerFactor, requestFactor } = getTerms(settlement);
    followDiplomacy(settlement, proposer);
    setProduct(worth, offerAmount, `${offerResource.name} offered per year: ${offerAmount}`, [getGood(settlement, offerResource).value, offerFactor]);
    const requested = getGood(settlement, requestResource);
    setProduct(cost, requestAmount, `${requestResource.name} asked for per year: ${requestAmount}`, [requested.value, requestFactor]);
    return { worth, cost, deliverable: requested.deliverable };
}

/**
 * What a deal is worth to the settlement that proposes it, and what it costs it, both at its own middle prices: the trade
 * screen warns when it gives much more than it gets (question 65). `worth` is what it gets, `cost` what it gives.
 */
export function judgeForProposer({ proposer, offerResource, offerAmount, requestResource, requestAmount }) {
    const { worth, cost } = getTerms(proposer);
    setProduct(worth, requestAmount, `${requestResource.name} asked for per year: ${requestAmount}`, [getGood(proposer, requestResource).value]);
    setProduct(cost, offerAmount, `${offerResource.name} offered per year: ${offerAmount}`, [getGood(proposer, offerResource).value]);
    return { worth, cost };
}
