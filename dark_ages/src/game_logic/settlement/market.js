import { Variable, VariableModifier, addition, subtraction, scaledMultiplication, scaledAddition, multiplication, min, VariableComponent, CumulatorComponent } from "../UIUtils";
import { Button } from "@mui/material";
import UIBase from "../UIBase";
import { CustomTooltip, roundNumber } from "../utils";
import { ThemeContext } from "../theme";
import { usePriority } from "./allocation";
import { isNoticeable, lossColor } from "./resource";


export class Market {
    constructor(props) {
        this.resourceStorages = props.resourceStorages;
        this.idealPrices = props.idealPrices;
        this.population = props.population;
        // The part of the purchases that the gold of the faction can pay today, from 0 to 1 (questions 35 and 58)
        this.shareOfPurchasesPaid = props.shareOfPurchasesPaid;
        if (!props.population || !this.idealPrices || !this.resourceStorages || !props.tradeFactor || !props.shareOfPurchasesPaid) {
            throw Error("need this stuff");
        }
        let defaultPenalty = 0.35;
        let one = new Variable({startingValue: 1});
        let zero = new Variable({startingValue: 0});
        this.marketSellPriceFactor = new Variable({
            name: "market sell price factor", startingValue: (1 - defaultPenalty), max: one,
            modifiers: [
                new VariableModifier({variable: props.tradeFactor, type: scaledAddition, scale: defaultPenalty*0.8, exponent: 0.75})
            ]
        });
        this.marketBuyPriceFactor = new Variable({
            name: "market buy price factor", startingValue: 1 + defaultPenalty, min: one, type: multiplication, 
            modifiers: [
                new VariableModifier({variable: props.tradeFactor, type: scaledAddition, scale: -defaultPenalty*0.8, exponent: 0.75})
            ]
        });
        this.marketAmountFactor = new Variable({
            name: "market amount factor", startingValue: 0, type: multiplication,
            modifiers: [
                new VariableModifier({variable: props.tradeFactor, type: scaledAddition, scale: 1, exponent: 0.75, bias: 0.25})
            ]
        });
        // How much of each resource you can buy per day, and how much you can sell. Overflow counts as selling.
        this.tradeLimit = new Variable({name: "trade limit per resource", startingValue: 0, modifiers: [
            new VariableModifier({variable: this.population, type: addition}),
            new VariableModifier({variable: this.marketAmountFactor, type: multiplication}),
        ]});
        this.marketResources = this.resourceStorages.map(resourceStorage => {
            let resource = resourceStorage.resource;
            if (!resource.storageMultiplier) {
                return null;
            }
            if (!(resource.name in this.idealPrices)) {
                throw Error("need all resources")
            }
            let desiredSellProp = new Variable({name: `wanted sales of ${resource.name} per inhabitant per day`, startingValue: 0, min: zero, max: this.marketAmountFactor});
            let buyProp = new Variable({name: `purchases of ${resource.name} per inhabitant per day`, startingValue: 0, min: zero,  max: this.marketAmountFactor,
                modifiers: [new VariableModifier({variable: props.bankrupt, type:scaledMultiplication, bias:1,scale:-1})]
            });
            let desiredSellAmount = new Variable({name: `total selling of ${resource.name}`, startingValue: 0, modifiers: [
                new VariableModifier({variable: this.population, type: addition}),
                new VariableModifier({variable: desiredSellProp, type: multiplication}),
            ]});
            let desiredBuyAmount = new Variable({name: `${resource.name} that you want to buy`, startingValue: 0, modifiers: [
                new VariableModifier({variable: this.population, type: addition}),
                new VariableModifier({variable: buyProp, type: multiplication}),
            ]});
            // Only what fits is bought: the room at the start of the day, plus what is used today, minus what is added besides
            // the purchase. The purchase itself is left out, so it doesn't depend on itself. When the storage is full, this
            // buys what is used each day, so it doesn't go on and off.
            const roomToBuy = new Variable({name: `room for buying ${resource.name}`, startingValue: 0, min: zero, modifiers: [
                new VariableModifier({variable: resourceStorage.totalStorage, type: addition}),
                new VariableModifier({variable: resourceStorage.startOfDay, type: subtraction}),
                new VariableModifier({variable: resourceStorage.supplyBesidesPurchases, type: subtraction}),
                new VariableModifier({variable: resourceStorage.wantedToday, type: addition}),
            ]});
            const wantedBuyAmount = new Variable({name: `${resource.name} that you want to buy and have room for`, startingValue: 0, modifiers: [
                new VariableModifier({variable: desiredBuyAmount, type: addition}),
                new VariableModifier({variable: roomToBuy, type: min, customPriority: 5}),
            ]});
            // You can't spend past 0: if the gold isn't enough for all purchases, each gets the same part, and the rest waits
            let buyAmount = new Variable({name: `buying amount of ${resource.name}`, startingValue: 0, modifiers: [
                new VariableModifier({variable: wantedBuyAmount, type: addition}),
                new VariableModifier({variable: this.shareOfPurchasesPaid, type: multiplication}),
            ]});
            let actualSellPropProp = resourceStorage.addDemand(`market`, desiredSellAmount, usePriority.market).proportion;
            resourceStorage.addSupply(buyAmount, true);
            let actualSellProp = new Variable({name: `actual sales of ${resource.name} per inhabitant per day`, startingValue: 0, modifiers: [
                new VariableModifier({variable: desiredSellProp, type: addition}),
                new VariableModifier({variable: actualSellPropProp, type: multiplication}),
            ]});
            let actualSellAmount = new Variable({name: `selling amount of ${resource.name}`, startingValue: 0, modifiers: [
                new VariableModifier({variable: this.population, type: addition}),
                new VariableModifier({variable: actualSellProp, type: multiplication}),
            ]});
            let marketSellPrice = new Variable({name: `${resource.name} market sell price`, startingValue: this.idealPrices[resource.name],
                modifiers: [new VariableModifier({variable: this.marketSellPriceFactor, type: multiplication})]
            });
            let marketBuyPrice = new Variable({name: `${resource.name} market buy price`, startingValue: this.idealPrices[resource.name],
                modifiers: [new VariableModifier({variable: this.marketBuyPriceFactor, type: multiplication})]
            });
            let marketSellIncome = new Variable({name: `income from ${resource.name}`, startingValue: 0, modifiers: [
                new VariableModifier({variable: actualSellAmount, type: addition}),
                new VariableModifier({variable: marketSellPrice, type: multiplication}),
            ]}); 
            let marketBuyCosts = new Variable({name: `costs from ${resource.name}`, startingValue: 0, modifiers: [
                new VariableModifier({variable: buyAmount, type: addition}),
                new VariableModifier({variable: marketBuyPrice, type: multiplication}),
            ]}); 
            // What all you want to buy would cost, if the gold were enough. The faction compares it with its gold.
            const wantedBuyCosts = new Variable({name: `cost of the ${resource.name} that you want to buy`, startingValue: 0, modifiers: [
                new VariableModifier({variable: wantedBuyAmount, type: addition}),
                new VariableModifier({variable: marketBuyPrice, type: multiplication}),
            ]});
            // What doesn't fit in the storage is sold, as far as the trade limit allows after the normal sales. The rest is lost.
            const { expectedExcess } = resourceStorage;
            const roomForOverflow = new Variable({name: `${resource.name} that can still be sold`, startingValue: 0, min: zero, modifiers: [
                new VariableModifier({variable: this.tradeLimit, type: addition}),
                new VariableModifier({variable: actualSellAmount, type: subtraction}),
            ]});
            const overflowSold = new Variable({name: `overflow of ${resource.name} sold`, startingValue: 0, modifiers: [
                new VariableModifier({variable: expectedExcess, type: addition}),
                new VariableModifier({variable: roomForOverflow, type: min, customPriority: 5}),
            ]});
            const overflowLost = new Variable({name: `${resource.name} lost, storage is full and trade limit is reached`, startingValue: 0, modifiers: [
                new VariableModifier({variable: expectedExcess, type: addition}),
                new VariableModifier({variable: overflowSold, type: subtraction}),
            ]});
            resourceStorage.overflowLost = overflowLost;
            const autoSellIncome = new Variable({name: `auto-sell overflow income from ${resource.name}`, startingValue: 0, modifiers: [
                new VariableModifier({variable: overflowSold, type: addition}),
                new VariableModifier({variable: marketSellPrice, type: multiplication}),
            ]});
            return {
                resource,
                idealPrice: this.idealPrices[resource.name],
                marketSellPrice,
                marketBuyPrice,
                buyProp,
                isBankrupt: () => props.bankrupt.currentValue > 0, // Why buyProp can be less than chosen, see whyLessBought()
                desiredBuyAmount,
                roomToBuy,
                wantedBuyAmount,
                buyAmount,
                wantedBuyCosts,
                shareOfPurchasesPaid: this.shareOfPurchasesPaid,
                marketSellIncome,
                desiredSellProp,
                actualSellProp,
                actualSellAmount,
                netIncome: new Variable({name: `net income from ${resource.name}`, startingValue: 0, modifiers: [
                    new VariableModifier({variable: marketSellIncome, type: addition}),
                    new VariableModifier({variable: marketBuyCosts, type: subtraction}),
                ]}),
                overflowSold,
                overflowLost,
                autoSellIncome,
            }
        }).filter(v => v);
        this.netMarketIncome = new Variable({name: `net daily cost of current market trading`, startingValue: 0, modifiers:[]})
        this.netMarketIncome.setModifiers(this.marketResources.map(marketResource => {
            return new VariableModifier({variable: marketResource.netIncome, type:addition});
        }));
        // The faction compares these with its gold, see Faction.shareOfPurchasesPaid
        this.totalSellIncome = new Variable({name: `income from sales`, startingValue: 0, modifiers:
            this.marketResources.map(mr => new VariableModifier({variable: mr.marketSellIncome, type: addition}))
        });
        this.totalWantedBuyCosts = new Variable({name: `cost of the purchases that you want`, startingValue: 0, modifiers:
            this.marketResources.map(mr => new VariableModifier({variable: mr.wantedBuyCosts, type: addition}))
        });
        // Sum of all per-resource auto-sell overflow income this tick.
        // Faction.totalAutoSellIncome sums it, so that it appears in the treasury's expectedChange.
        this.totalAutoSellIncome = new Variable({name: `total auto-sell overflow income`, startingValue: 0, modifiers:
            this.marketResources.map(mr => new VariableModifier({variable: mr.autoSellIncome, type: addition}))
        });
    }
    /**
     * @param {Object.<string, number>} idealPrices
     * @param {Object.<string, Variable[]>} [priceFactors] the local price factors (e.g. the harvest) in each ideal price, shown in the price tooltips
     */
    setNewIdealPrices(idealPrices, priceFactors = {}) {
        this.idealPrices = idealPrices;
        this.marketResources.forEach(marketResource => {
            const name = marketResource.resource.name;
            marketResource.idealPrice = this.idealPrices[name];
            const explanations = [`ideal price: ${roundNumber(this.idealPrices[name], 2)}`].concat(
                (priceFactors[name] || []).map(factor => ({ text: 'including the', variable: factor, textPriority: true })));
            marketResource.marketSellPrice.setNewBaseValue(this.idealPrices[name], explanations);
            marketResource.marketBuyPrice.setNewBaseValue(this.idealPrices[name], explanations);
        });
    }
    /** The market resource for this resource. Some can't be traded: then it's undefined. */
    find(resource) {
        return this.marketResources.find(marketResource => marketResource.resource === resource);
    }
    /**
     * What to change to buy more (direction 1) or sell more (direction -1): if you are doing the opposite, that goes down first
     * The base values count: what you buy while bankrupt is 0, but comes back later, so selling first stops it
     * @returns {{ variable: Variable, sign: number }} whether to increase (1) or decrease (-1) the variable
     */
    getTradeVariable({ buyProp, desiredSellProp }, direction) {
        const [more, less] = direction > 0 ? [buyProp, desiredSellProp] : [desiredSellProp, buyProp];
        const isOpposite = more.baseValue === 0 && less.baseValue > 0;
        return isOpposite ? { variable: less, sign: -1 } : { variable: more, sign: 1 };
    }
    /**
     * Buying more first sells less, and the other way round. What is left of the amount then crosses over: selling 0.3 while
     * buying 0.15 ends selling 0.15 (decided 2026-12-18, question 67).
     * @param amount per inhabitant per day
     * @param canCrossOver if false, it stops at 0 (buying while bankrupt)
     */
    changeTrade(marketResource, direction, amount, canCrossOver = true) {
        const { variable, sign } = this.getTradeVariable(marketResource, direction);
        if (sign < 0) {
            const left = Math.round((amount - variable.baseValue) * 1e9) / 1e9; // So that 0.3 - 0.15 is 0.15
            variable.setNewBaseValue(Math.max(0, variable.baseValue - amount), 'set by player');
            if (left > 0 && canCrossOver) this.changeTrade(marketResource, direction, left);
            return;
        }
        const wanted = variable.baseValue + amount;
        // The Variable keeps it within its maximum by itself, but only the tooltip can tell the player
        const isTooMuch = wanted > variable.max.currentValue;
        variable.setNewBaseValue(wanted, isTooMuch ? ['set by player', { text: 'but at most the', variable: variable.max, textPriority: true }] : 'set by player');
    }
    /** Whether you can't buy (direction 1) or sell (direction -1) any more of it */
    isAtLimit(marketResource, direction) {
        const { variable, sign } = this.getTradeVariable(marketResource, direction);
        return sign === 1 && variable.baseValue >= variable.max.currentValue;
    }
}



/** Why less is bought than was chosen: bankruptcy, or the market amount factor, which the trade factor sets (e.g. a blizzard) */
function whyLessBought({ buyProp, isBankrupt }) {
    if (isBankrupt()) return 'paused while bankrupt';
    return `at most ${roundNumber(buyProp.max.currentValue, 2)} now: the ${buyProp.max.name}, from the trade factor`;
}

export class MarketResourceComponent extends UIBase {
    constructor(props){
        super(props);
        this.addVariableGetters(['buyProp', 'desiredSellProp', 'marketSellPrice', 'autoSellIncome', 'overflowLost', 'shareOfPurchasesPaid']
            .map(key => ({ key, get: ({ marketResource }) => marketResource[key] })));
    }
    childRender() {
        this.marketResource = this.props.marketResource;
        const mr = this.marketResource;
        const selling = mr.desiredSellProp.currentValue > 0;
        const buying = mr.buyProp.baseValue > 0; // Also while bankrupt, when it is 0 until the debts are paid
        const theme = this.context;
        const c = theme ? theme.colors : null;
        // resourceStorage is passed from SettlementComponent so we can show amount + delta
        const resourceStorage = this.props.resourceStorage;

        const btnSx = c ? {
            minHeight: '100%', maxHeight: '100%', minWidth: '120px', maxWidth: '120px',
            borderColor: c.btnBorder,
            color: c.btnText,
            '&:hover': { borderColor: c.accentHover, backgroundColor: c.contentBgHover },
        } : { minHeight: '100%', maxHeight: '100%', minWidth: '120px', maxWidth: '120px' };

        const icon = mr.resource.icon || '';

        return <span style={{alignItems: "center", justifyContent: "center", fontSize: 14}}>
            <div>
            {icon && <span style={{ fontSize: '16px', marginRight: '4px' }}>{icon}</span>}
            <VariableComponent variable={mr.marketSellPrice} /><br/>
            <VariableComponent variable={mr.marketBuyPrice} /><br/>
            {/* Storage amount + delta — same display as the resources section */}
            {resourceStorage && resourceStorage.cumulates && (
                <span>
                    <CumulatorComponent variable={resourceStorage.amount} showName={false}
                        description={`Current ${mr.resource.name} in storage and expected daily change.`} /><br/>
                </span>
            )}
            {selling && <span>
                <VariableComponent variable={mr.desiredSellProp} description="How much you want to sell each day, per inhabitant. At most the market amount factor." /><br/>
                <VariableComponent variable={mr.actualSellProp} description="How much is really sold each day, per inhabitant (less if there is not enough in storage)." /><br/>
                <VariableComponent variable={mr.actualSellAmount} description="Actual units sold per day." /><br/>
            </span>}
            {buying && <span>
                <VariableComponent variable={mr.buyProp} showMax={true} description="How much you want to buy each day, per inhabitant. At most the market amount factor. Nothing is bought while you are bankrupt." />
                {mr.buyProp.currentValue < mr.buyProp.baseValue && <span style={{color: 'grey'}}> ({roundNumber(mr.buyProp.baseValue, 2)} chosen, {whyLessBought(mr)})</span>}<br/>
                <VariableComponent variable={mr.buyAmount} description="Units bought per day: only what fits in the storage, and only what the gold of the treasury and today's sales can pay." /><br/>
                {mr.shareOfPurchasesPaid.currentValue < 1 && mr.buyProp.currentValue > 0 && <span><VariableComponent variable={mr.shareOfPurchasesPaid} style={{color: lossColor}}
                    description="The gold is not enough for all purchases: each gets this part of what you want, and the rest waits until there is gold. You can't spend past 0." /><br/></span>}
            </span>}
            {(buying || selling) && <span><VariableComponent variable={mr.netIncome} description="Net gold income from this resource per day (sell income minus buy costs)." /></span>}
            {mr.autoSellIncome.currentValue > 0 && <span><br/><VariableComponent variable={mr.autoSellIncome} description="Gold per day from selling what doesn't fit in the storage. Counts for the same trade limit as normal sales." /></span>}
            {isNoticeable(mr.overflowLost) && <span><br/><VariableComponent variable={mr.overflowLost} style={{color: lossColor}} /></span>}
            </div>
            {[[this.props.buyRule, 1, 'Buy'], [this.props.sellRule, -1, 'Sell']].map(([rule, direction, label]) =>
                <CustomTooltip key={label} items={[rule.reason || (direction > 0 ? 'Buy more each day, or sell less' : 'Sell more each day, or buy less')]}>
                    <span>{/* The tooltip doesn't work on a disabled button itself */}
                        <Button variant={"outlined"} disabled={!rule.allowed} onClick={(e) => this.props.buyFromMarket(e, direction)} sx={btnSx}>{label}</Button>
                    </span>
                </CustomTooltip>
            )}
        </span>
    }
}
MarketResourceComponent.contextType = ThemeContext;
