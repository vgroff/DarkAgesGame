import { Variable, VariableModifier, addition, invLogit, multiplication, priority } from '../UIUtils.js';
import { Logger } from '../logger.js';
import { roundNumber } from '../utils.js';
import { MilitaryUnits } from './military.js';
import { Resources } from './resource.js';

/**
 * §4.2 The soldiers of a settlement. They are kept as resources, one per type of unit, and everything here follows those.
 */
export class Army {
    constructor(settlement) {
        this.settlement = settlement;
        // Sum of (unit count × attack value), modified by leader strategy (see setLeader)
        this.strength = new Variable({ name: "Army strength", owner: settlement, startingValue: 0,
            modifiers: this.getUnitStorages().map(({ resource, amount }) =>
                new VariableModifier({ name: `${resource.name} attack`, type: addition, startingValue: 0, modifiers: [
                    new VariableModifier({ variable: amount, type: addition }),
                    new VariableModifier({ name: "attack value", startingValue: MilitaryUnits.attackValues[resource.name], type: multiplication })
                ]})
            )
        });
        this.soldiers = new Variable({ name: "soldiers", owner: settlement, startingValue: 0, modifiers: this.getUnitStorages().map(({ resource, amount }) =>
            new VariableModifier({ name: resource.name, variable: amount, type: addition })
        )});
        settlement.populationSizeExternal.subscribe(() => {
            if (!settlement.peopleChangesHeld) this.disarmSurplus(); // See Settlement.upgradeBuilding()
        });
    }
    /** The strategy of the leader makes the army stronger or weaker */
    setLeader(leader) {
        if (this.strategyModifier) {
            this.strength.removeModifier(this.strategyModifier);
        }
        this.strategyModifier = new VariableModifier({
            name: "strategy army modifier",
            type: multiplication,
            startingValue: 0,
            modifiers: [
                new VariableModifier({ variable: leader.strategy, type: addition }),
                new VariableModifier({
                    type: invLogit,
                    invLogitSpeed: 3,
                    bias: 0.8,
                    scale: 0.45,
                    startingValue: 0.5,
                    customPriority: priority.exponentiation + 1
                })
            ]
        });
        this.strength.addModifier(this.strategyModifier);
    }
    getStorage(resource) {
        return this.settlement.resourceStorages.find(rs => rs.resource === resource);
    }
    getUnitStorages() {
        return this.settlement.resourceStorages.filter(rs => MilitaryUnits.allUnitNames.includes(rs.resource.name));
    }
    log(message, unitResource, count) {
        Logger.debug(`${message}: ${count}× ${unitResource.name}`, {
            settlement: this.settlement.name,
            unit: unitResource.name,
            count,
            armyStrength: this.strength.currentValue,
            day: this.settlement.gameClock.currentValue,
        });
    }
    /** If there are more soldiers than people, the weakest hand in their weapons */
    disarmSurplus() {
        let surplus = this.soldiers.currentValue - this.settlement.populationSizeExternal.currentValue;
        const attackValue = unitStorage => MilitaryUnits.attackValues[unitStorage.resource.name];
        const weakestFirst = this.getUnitStorages().sort((a, b) => attackValue(a) - attackValue(b));
        const disarmed = [];
        for (const { resource, amount } of weakestFirst) {
            const count = Math.min(surplus, amount.baseValue);
            if (count > 0) {
                this.disarm(resource, count);
                surplus -= count;
                disarmed.push({ resource, count });
            }
        }
        if (disarmed.length > 0) { // Whatever made the people fewer (an event, homes lost, rations) doesn't say this itself
            const total = disarmed.reduce((sum, { count }) => sum + count, 0);
            const units = disarmed.map(({ resource, count }) => `${count} ${resource.name}`).join(', ');
            this.settlement.logMessage(`${total} soldiers of ${this.settlement.name} handed in their weapons (${units}), as there were more soldiers than people.`);
        }
    }
    /**
     * Convert weapons → armed unit resource. There can't be more soldiers than people.
     * @param {Resource} unitResource - the unit type (e.g. Resources.ironSpears)
     * @param {number} count - number of soldiers to arm
     * @returns {boolean} true if successful
     */
    arm(unitResource, count) {
        const weaponCost = MilitaryUnits.weaponCosts[unitResource.name];
        if (!weaponCost) {
            Logger.warn(`armSoldiers: no weapon cost entry for "${unitResource.name}"`);
            return false;
        }
        const weaponStorage = this.getStorage(Resources[weaponCost.resourceName]);
        const needed = weaponCost.amount * count;
        // Like building, arming may use the stock at the end of today, which the screen shows (open question 37)
        const have = weaponStorage.getAvailableToBuild();
        if (have < needed - 1e-9) {
            Logger.warn(`armSoldiers: insufficient ${weaponCost.resourceName} — need ${needed}, have baseValue=${have} currentValue=${weaponStorage.amount.currentValue}`, { unit: unitResource.name });
            return false;
        }
        if (this.soldiers.currentValue + count > this.settlement.populationSizeExternal.currentValue) {
            Logger.warn(`armSoldiers: not enough people for ${count} more soldiers`, { unit: unitResource.name });
            return false;
        }
        weaponStorage.payToday(needed, `arm ${unitResource.name}`); // What the stock can't pay comes from what is made today
        this.getStorage(unitResource).oneOffSupply(count, `arm ${unitResource.name}`);
        this.log('Armed soldiers', unitResource, count);
        return true;
    }
    /**
     * What disarming gives back, for the player to see before: { resource, amount, doesNotFit, text }, or null. What
     * doesn't fit in the storage is sold as overflow, as far as the trade limit allows, and the rest is lost (play test round 4).
     */
    describeDisarm(unitResource, count) {
        const weaponCost = MilitaryUnits.weaponCosts[unitResource.name];
        const storage = weaponCost && this.getStorage(Resources[weaponCost.resourceName]);
        if (!storage) return null;
        const amount = weaponCost.amount * count;
        const doesNotFit = Math.max(0, amount - storage.getRoom());
        const round = number => roundNumber(number, 2);
        return {
            resource: storage.resource, amount, doesNotFit,
            text: `${round(amount)} ${storage.resource.name} back${doesNotFit > 0
                ? `, of which ${round(doesNotFit)} don't fit in the storage: sold as overflow as far as the trade limit allows, or lost` : ''}`,
        };
    }
    /** The opposite of arm(): the weapons go back to the storage, and what doesn't fit is sold like other overflow. Returns whether that was possible. */
    disarm(unitResource, count) {
        const unitStorage = this.getStorage(unitResource);
        if (!unitStorage || unitStorage.amount.baseValue < count) return false;
        unitStorage.oneOffDemand(count, `disarm ${unitResource.name}`);
        const weaponCost = MilitaryUnits.weaponCosts[unitResource.name];
        if (weaponCost) {
            const weaponStorage = this.getStorage(Resources[weaponCost.resourceName]);
            const overflowBefore = this.readOverflow(weaponStorage);
            const didNotFit = weaponStorage.deliver(weaponCost.amount * count, `disarm ${unitResource.name}`);
            if (didNotFit > 0) this.tellOverflow(weaponStorage, didNotFit, overflowBefore);
        }
        this.log('Disarmed soldiers', unitResource, count);
        return true;
    }
    /** What of the overflow of a storage is sold and lost today, as the market shows it */
    readOverflow(storage) {
        const marketResource = this.settlement.market?.marketResources.find(({ resource }) => resource === storage.resource);
        return marketResource
            ? { sold: marketResource.overflowSold.currentValue, lost: marketResource.overflowLost.currentValue, price: marketResource.marketSellPrice.currentValue }
            : { sold: 0, lost: storage.expectedExcess.currentValue, price: 0 };
    }
    /** Weapons handed in that don't fit in the storage are sold or lost like other overflow, which the player should know */
    tellOverflow(storage, didNotFit, before) {
        const after = this.readOverflow(storage);
        const sold = Math.max(0, after.sold - before.sold);
        const lost = Math.max(0, after.lost - before.lost);
        const round = number => roundNumber(number, 2);
        this.settlement.logMessage(`${round(didNotFit)} ${storage.resource.name} handed in did not fit in the storage of ${this.settlement.name}. `
            + `At the end of the day it is sold as overflow, as far as the trade limit allows: ${round(sold)} for ${round(sold * after.price)} gold`
            + `${lost > 0 ? `, and ${round(lost)} is lost` : ''}.`);
    }
    /**
     * Soldiers who die leave both the army and the population, and their weapons are gone.
     * @param {string[]} unitNames - the units that the dead come from; each soldier is equally likely to die
     * @param {number} count
     * @returns {string[]} the unit name of each soldier who died
     */
    kill(unitNames, count) {
        if (count <= 0) return [];
        const soldiers = this.getUnitStorages().filter(rs => unitNames.includes(rs.resource.name))
            .flatMap(unitStorage => Array(Math.floor(unitStorage.amount.baseValue)).fill(unitStorage));
        const dead = [];
        for (let i = 0; i < count; i++) {
            const [unitStorage] = soldiers.splice(Math.floor(Math.random() * soldiers.length), 1);
            unitStorage.oneOffDemand(1, 'killed in battle');
            dead.push(unitStorage.resource.name);
        }
        const population = this.settlement.populationSizeInternal;
        population.setNewBaseValue(Math.max(1, population.baseValue - count), `${count} killed in battle`);
        return dead;
    }
}
