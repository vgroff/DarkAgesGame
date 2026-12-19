import {VariableModifier, Variable, VariableComponent, Cumulator, subtraction, addition, CumulatorComponent, multiplication } from '../UIUtils.js';
import { titleCase, CustomTooltip, roundNumber } from '../utils.js';
import React from 'react';
import UIBase from '../UIBase';
import {Logger} from '../logger.js';
import { bankingOrder, ResourceAllocator, usePriority } from './allocation.js';

export class Resource {
    constructor(props) {
        this.name = props.name;
        this.storageMultiplier = props.storageMultiplier;
        this.productionRatio = props.productionRatio;
        this.description = props.description || "";
        this.cumulates = props.cumulates === undefined ? true : props.cumulates;
        this.startingAmount = props.startingAmount;
        this.defaultBuilding = props.defaultBuilding || null; // Only needed for traded resources to calculate prices
        this.icon = props.icon || '';
        this.canBeTransported = props.canBeTransported !== false; // Labour time can't be put on a cart, so it can't be traded with another settlement
    }
}

export class ResourceStorage {
    constructor(props) {
        this.resource = props.resource;
        this.size = props.size;
        this.gameClock = props.gameClock;
        this.cumulates = props.resource.cumulates;
        if (!(this.size instanceof Variable)) {
            throw Error("need storage size");
        }
        this.allocator = props.allocator || new ResourceAllocator(props.gameClock);
        this.demands = []; // The needs (see ResourceAllocator.addUser) of everyone who uses this, in the order in which they get it
        this.outsideSupplies = []; // Supplies that are not made by a building, like purchases
        this.supplySubscriptions = new Map();
        let zero = new Variable({name: 'zero', startingValue: 0});
        this.totalStorage = new Variable({name: `${this.resource.name} storage`, startingValue: 0, type:addition,
            modifiers: [
                new VariableModifier({name: "space in the storage buildings", startingValue: this.resource.storageMultiplier, type: addition, modifiers: [
                new VariableModifier({type: multiplication, variable: this.size})
            ]})
        ]});
        // Production, purchases, deliveries and weapons handed in: not only production
        this.supply = new VariableModifier({name: `${this.resource.name} added today`, startingValue:0, type:addition, modifiers:[]});
        this.demand = new VariableModifier({name: `${this.resource.name} daily demand`, startingValue:0,  type:subtraction, modifiers:[]});
        this.change = new Variable({name: "prospective change", startingValue:0,  type:subtraction, modifiers:[this.supply, this.demand]})
        // What the market looks at to buy only what fits, see Market. Not the purchases themselves, or they would depend on themselves.
        this.startOfDay = new Variable({name: `${this.resource.name} at the start of the day`, startingValue: 0});
        this.supplyBesidesPurchases = new Variable({name: `${this.resource.name} added today, besides purchases`, startingValue: 0});
        this.wantedToday = new Variable({name: `${this.resource.name} that everyone wants today`, startingValue: 0}); // The allocator sets it
        // Building and upgrading may use what the screen shows, the stock at the end of today (open question 37). What the
        // stock at the start of the day can't pay is paid from what is added today, before anyone else uses it. See payToday()
        // What is still unpaid at the end of the day (fewer workers after building) is owed the next day, until it is paid.
        this.owedToday = new Variable({name: `${this.resource.name} owed for building, paid first`, startingValue: 0});
        this.demand.variable.addModifier(new VariableModifier({variable: this.owedToday, type: addition}));
        this.unpaidAtTheEnd = 0;
        if (props.gameClock) {
            props.gameClock.subscribe(() => {
                // Just before the storages bank (sharing has stopped): the stock would go below 0 by what is not paid
                this.unpaidAtTheEnd = this.owedToday.currentValue > 0
                    ? Math.max(0, -(this.amount.baseValue + this.supply.variable.currentValue - this.demand.variable.currentValue)) : 0;
                return true;
            }, (bankingOrder.stopSharing + bankingOrder.storages) / 2, 'building costs not paid today');
            props.gameClock.subscribe(() => {
                if (this.owedToday.baseValue !== 0 || this.unpaidAtTheEnd !== 0) { // Also the same amount, for the new explanation
                    this.owedToday.setNewBaseValue(this.unpaidAtTheEnd, this.unpaidAtTheEnd > 0
                        ? [{ text: `not paid yesterday: ${roundNumber(this.unpaidAtTheEnd, 2)}, paid first from the stock and what is added today` }]
                        : 'paid yesterday');
                }
                return true;
            }, bankingOrder.treasury, 'building costs paid'); // When all storages have banked it
        }
        let amountProps = {name: `${this.resource.name} amount`, startingValue: this.resource.startingAmount || 0,
        min: zero, max: this.resource.storageMultiplier ? this.totalStorage : undefined, timer:props.gameClock, timerPriority: bankingOrder.storages,
        minRelativeChange: 0, // Otherwise a small supply never reaches a large stock
        modifiers: [this.supply, this.demand]};
        if (this.cumulates) {
            this.amount = new Cumulator(amountProps);
        } else {
            amountProps.name = `Excess ${this.resource.name}`
            this.amount = new Variable(amountProps);
        }
        // expectedExcess: how much production would overflow storage this tick.
        // = max(0, baseValue + supply - demand - totalStorage)
        // Updated reactively whenever amount, supply, demand, or totalStorage changes.
        // Market sells it, up to the trade limit, so that the treasury's expectedChange shows it right away.
        this.expectedExcess = new Variable({name: `${this.resource.name} expected overflow`, startingValue: 0});
        this.overflowLost = null; // The part of it that can't be sold. Market makes this, if the resource can be traded
        const updateExpectedExcess = () => this.updateExpectedExcess();
        this.totalStorage.subscribe(updateExpectedExcess);
        this.supply.subscribe(updateExpectedExcess);
        this.demand.subscribe(updateExpectedExcess);
        // Whether the settlement has ever had some of it, so that its stock stays on the screen at 0 (open question 72)
        this.heldOnce = this.cumulates && this.amount.currentValue > 0;
        this.amount.subscribe(indent => {
            if (!this.heldOnce && this.cumulates && this.amount.currentValue > 0) this.heldOnce = true;
            this.updateDemands(indent); // In case someone set the stock directly
        });
        this.allocator.addStorage(this);
    }
    /**
     * Someone who wants `amount` every day. Buildings don't use this, as they can need several resources together.
     * @returns {object} the Variables that say how much of it there is, see ResourceAllocator.addUser()
     */
    addDemand(name, amount, priority = usePriority.citizens) {
        return this.allocator.addUser({ name, priority, needs: [{ storage: this, amount }] }).needs[0];
    }
    removeDemand(amount) {
        this.allocator.removeUser(this.demands.find(demand => demand.amount === amount).user);
        this.updateDemands();
    }
    oneOffDemand(amount, explanation) {
        if (!this.cumulates) {
            throw Error("doesnt make sense if variable doesnt cumulates/not implemented?")
        }
        let amountAtTurnStart = this.amount.baseValue;
        if (amount > amountAtTurnStart) {
            amount = amountAtTurnStart
        }
        this.amount.setNewBaseValue(amountAtTurnStart - amount, "Turn start + " + explanation);
        this.updateDemands(0);
        return amount;
    }
    /**
     * What there is to build or upgrade with: the stock at the end of today, which is what the screen shows (open question
     * 37). Building may use it all, so that the stock is 0 at the end of the day, but not more.
     */
    getAvailableToBuild() {
        return this.cumulates ? this.amount.currentValue : 0;
    }
    /**
     * Pays the cost of building or upgrading: from the stock at the start of the day, and what that can't pay from what
     * is added today (production, purchases), before anyone else uses it. Check getAvailableToBuild() first: if what is
     * added today becomes less later on (fewer workers), the part that is missing is owed the next day, until it is paid.
     */
    payToday(amount, explanation) {
        const fromStock = this.oneOffDemand(amount, explanation);
        const rest = amount - fromStock;
        if (rest > 1e-9) {
            this.owedToday.setNewBaseValue(this.owedToday.baseValue + rest, [
                ...(this.owedToday.baseValue > 0 ? [{ text: `earlier today: ${roundNumber(this.owedToday.baseValue, 2)}` }] : []),
                { text: `${explanation}: ${roundNumber(rest, 2)}, more than the stock at the start of the day` },
            ]);
            this.updateDemands(0);
        }
    }
    /** What doesn't fit in the storage is lost. */
    oneOffSupply(amount, explanation) {
        this.amount.setNewBaseValue(this.amount.baseValue + amount, "Turn start + " + explanation);
        this.updateDemands(0);
    }
    /**
     * Goods that arrive from elsewhere. What fits is stored. The rest is there for one day, like what is made that day:
     * it can be used, and what is left is overflow, which is sold.
     * @returns what didn't fit in the storage
     */
    deliver(amount, explanation) {
        const room = this.getRoom();
        this.oneOffSupply(Math.min(amount, room), explanation);
        if (amount <= room) return 0;
        const doesNotFit = new Variable({ name: `${explanation}, what did not fit`, startingValue: amount - room });
        this.addSupply(doesNotFit);
        const today = this.gameClock.currentValue;
        this.gameClock.subscribe(() => {
            if (this.gameClock.currentValue === today) return true;
            this.removeSupply(doesNotFit);
            return false; // Unsubscribes
        }, bankingOrder.treasury, 'end of a delivery'); // When all storages have banked it
        return amount - room;
    }
    /** How much more fits in the storage now, for deliver() */
    getRoom() {
        return this.resource.storageMultiplier ? Math.max(0, this.totalStorage.currentValue - this.amount.baseValue) : Infinity;
    }
    updateExpectedExcess() {
        if (this.allocator.isBanking || this.allocator.isSharing || !this.cumulates || !this.resource.storageMultiplier) {
            // Non-accumulating or unlimited storage resources never overflow
            return;
        }
        const base = this.amount.baseValue;
        // Less what is owed for building today: for the market, that is used before anything else
        this.startOfDay.setNewBaseValue(base - this.owedToday.currentValue, 'in storage at the start of the day, with what was added or used since');
        const net = this.supply.variable.currentValue - this.demand.variable.currentValue; // The demand includes what is owed
        const maxStorage = this.totalStorage.currentValue;
        const excess = Math.max(0, base + net - maxStorage);
        this.expectedExcess.setNewBaseValue(excess, excess === 0 ? 'Everything fits' : [
            { text: `Start of the day: ${roundNumber(base, 2)}` },
            { text: 'Added', variable: this.supply.variable, type: 'overflow', textPriority: true },
            { text: 'Used', variable: this.demand.variable, type: 'overflow', textPriority: true },
            { text: 'Room for', variable: this.totalStorage, type: 'overflow', textPriority: true },
        ]);
    }
    /** Shares out everything again. Happens by itself, except after changing the stock of a full storage */
    updateDemands(indent) {
        this.allocator.update(indent);
    }
    /** At the start of the day. What doesn't cumulate has no stock. */
    getStock() {
        return this.cumulates ? this.amount.baseValue : 0;
    }
    /** Can be below 0, if building today costs more than the stock: then it is paid from what is made today first */
    stockAndOutsideSupply() {
        return this.outsideSupplies.reduce((total, supply) => total + supply.currentValue, this.getStock() - this.owedToday.currentValue);
    }
    /**
     * For anything that doesn't come from a building. Those are added by ResourceAllocator.addUser().
     * @param isPurchase purchases don't count for the room that there is to buy, see Market
     */
    addSupply(supplyVariable, isPurchase = false) {
        this.addSupplyModifier(supplyVariable, isPurchase);
        this.outsideSupplies.push(supplyVariable);
        this.supplySubscriptions.set(supplyVariable, supplyVariable.subscribe(indent => this.updateDemands(indent)));
        this.allocator.usersChanged();
    }
    removeSupply(supplyVariable) {
        supplyVariable.unsubscribe(this.supplySubscriptions.get(supplyVariable));
        this.outsideSupplies = this.outsideSupplies.filter(supply => supply !== supplyVariable);
        this.removeSupplyModifier(supplyVariable);
        this.allocator.usersChanged();
    }
    addSupplyModifier(supplyVariable, isPurchase = false) {
        const totals = isPurchase ? [this.supply.variable] : [this.supply.variable, this.supplyBesidesPurchases];
        totals.forEach(total => total.addModifier(new VariableModifier({variable: supplyVariable, type:addition})));
    }
    removeSupplyModifier(supplyVariable) {
        [this.supply.variable, this.supplyBesidesPurchases].forEach(total => {
            const modifier = total.modifiers.find(modifier => modifier.variable === supplyVariable);
            if (modifier) total.removeModifier(modifier);
        });
    }
}


export const lossColor = '#c62828';
/** Whether a loss is worth showing: it would not be rounded to 0 */
export const isNoticeable = variable => Boolean(variable) && variable.currentValue >= 0.005;

export class ResourceStorageComponent extends UIBase {
    constructor(props) {
        super(props);
        this.addVariableGetters(['amount', 'overflowLost'].map(key => ({ key, get: ({ resourceStorage }) => resourceStorage[key] })));
    }
    childRender() {
        this.resourceStorage = this.props.resourceStorage;
        const icon = this.resourceStorage.resource.icon || '';
        const toolTipVars = [titleCase(this.resourceStorage.resource.description)];

        if (this.resourceStorage.cumulates) {
            return <span style={{alignItems: "center", justifyContent: "center"}}>
                <CustomTooltip items={toolTipVars}><span onClick={() => {Logger.setInspect(this.resourceStorage)}}>{icon} {titleCase(this.resourceStorage.resource.name)}: </span></CustomTooltip>
                <CumulatorComponent variable={this.resourceStorage.amount} showName={false}/><br />
                {isNoticeable(this.resourceStorage.overflowLost) && <span>
                    <VariableComponent variable={this.resourceStorage.overflowLost} style={{ color: lossColor }}/><br />
                </span>}
            </span>
        } else {
            // Flow resource: color excess green if > 0 (surplus), red if = 0 (none produced/no excess)
            const excessVal = this.resourceStorage.amount.currentValue;
            const excessColor = excessVal > 0 ? '#2e7d32' : '#c62828';
            return <span style={{alignItems: "center", justifyContent: "center"}}>
                <CustomTooltip items={toolTipVars}><span onClick={() => {Logger.setInspect(this.resourceStorage)}}>{icon} Excess {titleCase(this.resourceStorage.resource.name)}: </span></CustomTooltip>
                <VariableComponent variable={this.resourceStorage.amount} showName={false} style={{ color: excessColor }}/><br />
            </span>
        }
    }
}


export const Resources = {
    food:             new Resource({ name: "food",             storageMultiplier: 450,  productionRatio: 1.0,  icon: '🌾', description: "keeps your villagers alive" }),
    coal:             new Resource({ name: "coal",             storageMultiplier: 200,  productionRatio: 3.0,  icon: '🔥', description: "for smithing and keeping warm" }),
    mudHuts:          new Resource({ name: "mud huts",         storageMultiplier: null, productionRatio: 1.0,  icon: '🏚️', cumulates: false, description: "for living in" }),
    woodenHuts:       new Resource({ name: "wooden huts",      storageMultiplier: null, productionRatio: 1.0,  icon: '🏠', cumulates: false, description: "for living in" }),
    brickHouses:      new Resource({ name: "brick houses",     storageMultiplier: null, productionRatio: 1.0,  icon: '🏛️', cumulates: false, description: "for living in" }),
    beer:             new Resource({ name: "beer",             storageMultiplier: 450,  productionRatio: 4.0,  icon: '🍺', description: "helps keep your villagers happy" }),
    medicinalHerbs:   new Resource({ name: "medicinal herbs",  storageMultiplier: 200,  productionRatio: 12.0, icon: '🌿', description: "helps keep your villagers healthy" }),
    religion:         new Resource({ name: "religion",         storageMultiplier: null, productionRatio: 50.0, icon: '⛪', cumulates: false, description: "helps keep your villagers happy" }),
    entertainment:    new Resource({ name: "entertainment",    storageMultiplier: null, productionRatio: 40.0, icon: '🎭', cumulates: false, description: "helps keep your villagers happy" }),
    labourTime:       new Resource({ name: "labour time",      storageMultiplier: 0,    productionRatio: 1.0,  icon: '⚒️', startingAmount: 500, canBeTransported: false, description: "used for building, upkeep and upgrading" }),
    research:         new Resource({ name: "research",         storageMultiplier: null, productionRatio: 1.0,  icon: '📚', startingAmount: 1000, description: "for new research developements" }),
    wood:             new Resource({ name: "wood",             storageMultiplier: 200,  productionRatio: 1.0,  icon: '🪵', startingAmount: 100, description: "for building, upkeep and fuel" }),
    dirtPathAccess:   new Resource({ name: "dirt path access",   storageMultiplier: null, productionRatio: 1.0, icon: '🛤️', cumulates: false, startingAmount: 0, description: "improves general productivity and trade" }),
    gravelPathAccess: new Resource({ name: "gravel path access", storageMultiplier: null, productionRatio: 1.0, icon: '🛤️', cumulates: false, startingAmount: 0, description: "improves general productivity and trade" }),
    brickRoadAccess:  new Resource({ name: "brick road access",  storageMultiplier: null, productionRatio: 1.0, icon: '🛤️', cumulates: false, startingAmount: 0, description: "improves general productivity and trade" }),
    stone:            new Resource({ name: "stone",            storageMultiplier: 150,  productionRatio: 1.0,  icon: '🪨', startingAmount: 100, description: "for building and bricks" }),
    stoneBricks:      new Resource({ name: "stone bricks",     storageMultiplier: 200,  productionRatio: 1.0,  icon: '🧱', startingAmount: 100, description: "for building and upkeep" }),
    iron:             new Resource({ name: "iron",             storageMultiplier: 200,  productionRatio: 1.0,  icon: '⛏️', startingAmount: 100, description: "for tools and weapons" }),
    stoneTools:       new Resource({ name: "stone tools",      storageMultiplier: 200,  productionRatio: 20.0, icon: '🔨', startingAmount: 0, description: "improves productivity" }),
    ironTools:        new Resource({ name: "iron tools",       storageMultiplier: 200,  productionRatio: 20.0, icon: '🔨', startingAmount: 0, description: "improves productivity" }),
    steelTools:       new Resource({ name: "steel tools",      storageMultiplier: 200,  productionRatio: 20.0, icon: '🔨', startingAmount: 0, description: "improves productivity" }),
    stoneWeaponry:    new Resource({ name: "stone weaponry",   storageMultiplier: 50,   productionRatio: 1.0,  icon: '⚔️', startingAmount: 0, description: "for fighting" }),
    bows:             new Resource({ name: "bows",             storageMultiplier: 50,   productionRatio: 1.0,  icon: '🏹', startingAmount: 0, description: "for fighting" }),
    ironWeaponry:     new Resource({ name: "iron weaponry",    storageMultiplier: 50,   productionRatio: 1.0,  icon: '⚔️', startingAmount: 5, description: "for fighting" }),
    steelWeaponry:    new Resource({ name: "steel weaponry",   storageMultiplier: 50,   productionRatio: 1.0,  icon: '⚔️', startingAmount: 0, description: "for fighting" }),
    // §4.1 Military unit resources — armed soldiers (weapons converted to soldiers)
    // storageMultiplier: null so they are excluded from the market (no idealPrice)
    stoneSpears:      new Resource({ name: "stone spears",       storageMultiplier: null, productionRatio: 1, icon: '⚔️', cumulates: true, description: "Armed with stone spears (1 stone weapon each). Attack: 0.6" }),
    ironSpears:       new Resource({ name: "iron spears",        storageMultiplier: null, productionRatio: 1, icon: '⚔️', cumulates: true, description: "Armed with iron spears (1 iron weapon each). Attack: 1.2" }),
    ironSwords:       new Resource({ name: "iron swords",        storageMultiplier: null, productionRatio: 1, icon: '⚔️', cumulates: true, description: "Armed with iron swords (2 iron weapons each). Attack: 1.8" }),
    steelSpears:      new Resource({ name: "steel spears",       storageMultiplier: null, productionRatio: 1, icon: '⚔️', cumulates: true, description: "Armed with steel spears (1 steel weapon each). Attack: 2.0" }),
    steelShortSwords: new Resource({ name: "steel short swords", storageMultiplier: null, productionRatio: 1, icon: '⚔️', cumulates: true, description: "Armed with short swords (4 steel weapons each). Attack: 4.0" }),
    steelLongSwords:  new Resource({ name: "steel long swords",  storageMultiplier: null, productionRatio: 1, icon: '⚔️', cumulates: true, description: "Armed with long swords (10 steel weapons each). Attack: 10.0" }),
    shortbowmen:      new Resource({ name: "short bows",         storageMultiplier: null, productionRatio: 1, icon: '🏹', cumulates: true, description: "Armed with short bows (1 bow each). Attack: 1.2" }),
    warbowmen:        new Resource({ name: "war bows",           storageMultiplier: null, productionRatio: 1, icon: '🏹', cumulates: true, description: "Armed with war bows (3 bows each). Attack: 2.5" }),
    longbowmen:       new Resource({ name: "long bows",          storageMultiplier: null, productionRatio: 1, icon: '🏹', cumulates: true, description: "Armed with long bows (5 bows each). Attack: 4.0" }),
};
