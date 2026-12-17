import {VariableModifier, Variable, VariableComponent, Cumulator, subtraction, addition, CumulatorComponent, multiplication } from '../UIUtils.js';
import { titleCase, CustomTooltip } from '../utils.js';
import React from 'react';
import UIBase from '../UIBase';
import {Logger} from '../logger.js';
import { bankingOrder, ResourceAllocator } from './allocation.js';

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
    }
}

export class ResourceStorage {
    constructor(props) {
        this.resource = props.resource;
        this.size = props.size;
        this.cumulates = props.resource.cumulates;
        if (!(this.size instanceof Variable)) {
            throw Error("need storage size");
        }
        this.allocator = props.allocator || new ResourceAllocator(props.gameClock);
        this.allocator.addStorage(this);
        let zero = new Variable({name: 'zero', startingValue: 0});
        this.totalStorage = new Variable({name: `${this.resource.name} storage`, startingValue: 0, type:addition,
            modifiers: [
                new VariableModifier({startingValue: this.resource.storageMultiplier, type: addition, modifiers: [
                new VariableModifier({type: multiplication, variable: this.size})
            ]})
        ]});
        this.supply = new VariableModifier({name: `${this.resource.name} daily production`, startingValue:0, type:addition, modifiers:[]});
        this.demand = new VariableModifier({name: `${this.resource.name} daily demand`, startingValue:0,  type:subtraction, modifiers:[]});
        this.change = new Variable({name: "prospective change", startingValue:0,  type:subtraction, modifiers:[this.supply, this.demand]})
        let amountProps = {name: `${this.resource.name} amount`, startingValue: this.resource.startingAmount || 0,
        min: zero, max: this.resource.storageMultiplier ? this.totalStorage : undefined, timer:props.gameClock, timerPriority: bankingOrder.storages, modifiers: [this.supply, this.demand]};
        if (this.cumulates) {
            this.amount = new Cumulator(amountProps);
        } else {
            amountProps.name = `Excess ${this.resource.name}`
            this.amount = new Variable(amountProps);
        }
        // expectedExcess: how much production would overflow storage this tick.
        // = max(0, baseValue + supply - demand - totalStorage)
        // Updated reactively whenever amount, supply, demand, or totalStorage changes.
        // Used by Market to compute autoSellIncome reactively (so treasury expectedChange
        // reflects current overflow without waiting for the next tick's aggregate()).
        this.expectedExcess = new Variable({name: `${this.resource.name} expected overflow`, startingValue: 0});
        const updateExpectedExcess = () => this.updateExpectedExcess();
        this.amount.subscribe(updateExpectedExcess);
        this.totalStorage.subscribe(updateExpectedExcess);
        // Also update when supply or demand changes (they don't always trigger amount recalculate)
        this.supply.subscribe(updateExpectedExcess);
        this.demand.subscribe(updateExpectedExcess);
        let self = this;
        this.supply.subscribe((indent) => {
            self.updateDemands(indent);
        })
        this.demand.subscribe((indent) => {
            self.updateDemands(indent);
        })
        this.demands = [];
        // Stone has supply -> demand can come through -> amount goes down -> no more supply -> demand is zero
        // Need to break this cycle -> maybe separate a variable out for total storage
        // Should subscribe to supply but not to demand -> need to change on others demands tho
        // -> figure out which demands are already distributed?
    }
    addDemand(name, totalDemand, idealDesiredProp, actualDesiredProp, priority) {
        let idealDesiredPropFulfilled = new Variable({name: "ideal demand prop fulfilled", startingValue: 0});
        let actualDesiredPropFulfilled = new Variable({name: "demand prop fulfilled", startingValue: 0});
        this.demands.push({
            totalDemand,
            idealDesiredProp, 
            actualDesiredProp,
            idealDesiredPropFulfilled, 
            actualDesiredPropFulfilled,
            priority,
            totalDemandCb: totalDemand.subscribe(() => this.updateDemands()),
            idealDesiredPropCb: idealDesiredProp.subscribe(() => this.updateDemands()),
            actualDesiredPropCb: actualDesiredProp.subscribe(() => this.updateDemands())
        });
        this.demands.sort((a, b) => {
            return a.priority - b.priority;
        });
        this.demand.variable.addModifier(new VariableModifier({name: `${name} demand`, startingValue:0, type:addition, modifiers: [
            new VariableModifier({variable: totalDemand, type: addition}),
            new VariableModifier({variable: actualDesiredPropFulfilled, type: multiplication})
        ]}));
        this.updateDemands();
        return {idealDesiredPropFulfilled, actualDesiredPropFulfilled};
    }
    removeDemand(idealDesiredProp) {
        let demandObj = this.demands.find(demand => demand.idealDesiredProp === idealDesiredProp);
        this.demands = this.demands.filter(demand => demand.idealDesiredProp !== idealDesiredProp);
        this.demand.variable.removeModifier(this.demand.variable.modifiers.find(modifier => modifier.variable.modifiers.find(modifier => modifier.variable === demandObj.actualDesiredPropFulfilled)));
        demandObj.totalDemand.unsubscribe(demandObj.totalDemandCb);
        demandObj.actualDesiredProp.unsubscribe(demandObj.actualDesiredPropCb);
        demandObj.idealDesiredProp.unsubscribe(demandObj.idealDesiredPropCb);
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
    /** What doesn't fit in the storage is lost. */
    oneOffSupply(amount, explanation) {
        this.amount.setNewBaseValue(this.amount.baseValue + amount, "Turn start + " + explanation);
        this.updateDemands(0);
    }
    updateExpectedExcess() {
        if (this.allocator.isBanking || !this.cumulates || !this.resource.storageMultiplier) {
            // Non-accumulating or unlimited storage resources never overflow
            return;
        }
        const base = this.amount.baseValue;
        const net = this.supply.variable.currentValue - this.demand.variable.currentValue;
        const maxStorage = this.totalStorage.currentValue;
        const excess = Math.max(0, base + net - maxStorage);
        this.expectedExcess.setNewBaseValue(excess, `overflow: ${base.toFixed(2)} + ${net.toFixed(2)} - ${maxStorage.toFixed(2)}`);
    }
    updateDemands(indent) {
        if (this.allocator.isBanking) {
            return; // The allocator calls this again once everything is banked
        }
        let amountAtTurnStart = this.resource.cumulates ? this.amount.baseValue : 0;
        let totalSupply = amountAtTurnStart + this.supply.variable.currentValue;
        this.demands.forEach(demandObj => {
            let idealDemand = demandObj.totalDemand.currentValue * demandObj.idealDesiredProp.currentValue;
            let actualDemand = demandObj.totalDemand.currentValue * demandObj.actualDesiredProp.currentValue;
            if (idealDemand === 0) {
                demandObj.idealDesiredPropFulfilled.setNewBaseValue(0, "new demand calculated", indent);
            } else if (totalSupply >= idealDemand) {
                demandObj.idealDesiredPropFulfilled.setNewBaseValue(demandObj.idealDesiredProp.currentValue, "new demand calculated", indent);
            } else {
                demandObj.idealDesiredPropFulfilled.setNewBaseValue(demandObj.idealDesiredProp.currentValue * totalSupply / idealDemand, "new demand calculated", indent);
            }
            if (actualDemand === 0) {
                demandObj.actualDesiredPropFulfilled.setNewBaseValue(0, "new demand calculated", indent);
            } else if (totalSupply >= actualDemand) {
                totalSupply -= actualDemand;
                demandObj.actualDesiredPropFulfilled.setNewBaseValue(demandObj.actualDesiredProp.currentValue, "new demand calculated", indent);
            } else {
                demandObj.actualDesiredPropFulfilled.setNewBaseValue(demandObj.actualDesiredProp.currentValue * totalSupply / actualDemand, "new demand calculated", indent);
                totalSupply = 0;
            }
            if (isNaN(idealDemand) || isNaN(actualDemand) || isNaN(totalSupply)) {
                debugger;
                throw Error('nans');
            }
        });
        this.updateExpectedExcess(); // If the storage is full, the stock can change without changing what `amount` shows
    }
    addSupply(supplyVariable) {
        this.supply.variable.addModifier(new VariableModifier({variable: supplyVariable, type:addition}));
    }
    removeSupply(supplyVariable) {
        this.supply.variable.removeModifier(this.supply.variable.modifiers.find(modifier => modifier.variable === supplyVariable));
    }
}


export class ResourceStorageComponent extends UIBase {
    constructor(props) {
        super(props);
        this.resourceStorage = props.resourceStorage;
        this.toolTipVars = [
            titleCase(this.resourceStorage.resource.description)
        ]
        this.addVariables([this.resourceStorage.amount]);
    }
    childRender() {
        this.resourceStorage = this.props.resourceStorage;
        const icon = this.resourceStorage.resource.icon || '';

        if (this.resourceStorage.cumulates) {
            return <span style={{alignItems: "center", justifyContent: "center"}}>
                <CustomTooltip items={this.toolTipVars}><span onClick={() => {Logger.setInspect(this.resourceStorage)}}>{icon} {titleCase(this.resourceStorage.resource.name)}: </span></CustomTooltip>
                <CumulatorComponent variable={this.resourceStorage.amount} showName={false}/><br />
            </span>
        } else {
            // Flow resource: color excess green if > 0 (surplus), red if = 0 (none produced/no excess)
            const excessVal = this.resourceStorage.amount.currentValue;
            const excessColor = excessVal > 0 ? '#2e7d32' : '#c62828';
            return <span style={{alignItems: "center", justifyContent: "center"}}>
                <CustomTooltip items={this.toolTipVars}><span onClick={() => {Logger.setInspect(this.resourceStorage)}}>{icon} Excess {titleCase(this.resourceStorage.resource.name)}: </span></CustomTooltip>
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
    labourTime:       new Resource({ name: "labour time",      storageMultiplier: 0,    productionRatio: 1.0,  icon: '⚒️', startingAmount: 500, description: "used for building, upkeep and upgrading" }),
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
