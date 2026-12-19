import { VariableModifier, Variable, multiplication, addition, division, subtraction } from "../UIUtils";
import { describeChange } from "../utils";

/**
 * Within a Variable all additions come before all multiplications (see variable/modifier.js). So an amount that is added
 * is then scaled by every multiplier of that Variable, and the text of the effect says so.
 */
export const BEFORE_MULTIPLIERS = "(before multipliers)";

/** The text of a modifier: a percentage for a multiplication, else an amount that the multipliers still scale */
function describeModifier(what, amount, type) {
    return type === multiplication ? describeChange(what, amount) : `${describeChange(what, amount, false)} ${BEFORE_MULTIPLIERS}`;
}

/** Add a new modifier to a variable. Returns a function that removes it again. */
export function addModifier(variable, modifierProps) {
    const modifier = new VariableModifier(modifierProps);
    variable.addModifier(modifier);
    return () => variable.removeModifier(modifier);
}

/** Like addModifier(), but the effect fades linearly to nothing over `duration` days and then removes itself. */
function addFadingModifier(variable, {name, amount, type, duration, timer}) {
    // Proportion of the duration that has passed, goes from 0 to 1
    const durationFactor = new Variable({name: "duration factor", startingValue: -1*timer.currentValue, max: new Variable({startingValue: 1}),
        modifiers: [
            new VariableModifier({variable: timer, type: addition}),
            new VariableModifier({startingValue: duration, type: division})
        ]
    });
    let modifierProps;
    if (type === addition || type === subtraction) {
        // Goes from amount to 0: (1 - durationFactor)*amount
        modifierProps = {startingValue: 1, name, type, modifiers: [
            new VariableModifier({variable: durationFactor, type: subtraction}),
            new VariableModifier({startingValue: amount, type: multiplication})
        ]};
    } else if (type === multiplication) {
        // Goes from amount to 1: amount + durationFactor*(1-amount) = amount + durationFactor - durationFactor*amount
        modifierProps = {startingValue: amount, name, type, modifiers: [
            new VariableModifier({variable: durationFactor, type: addition}),
            new VariableModifier({type: subtraction, variable: new Variable({startingValue: 1, modifiers: [
                new VariableModifier({variable: durationFactor, type: multiplication}),
                new VariableModifier({startingValue: amount, type: multiplication}),
            ]})})
        ]};
    } else {
        throw Error("need to implement the behaviour in question")
    }
    const removeModifier = addModifier(variable, modifierProps);
    timer.subscribe(() => {
        if (durationFactor.currentValue >= 1) {
            removeModifier();
            durationFactor.setModifiers([]); // Stop listening to the timer
            return false; // return false to unsub
        }
    });
}

/** Run applyToBuilding on every building with this name. Returns a function that undoes all of them. */
function applyToBuildings(settlement, buildingName, applyToBuilding) {
    const undoFunctions = settlement.resourceBuildings
        .filter(building => building.name === buildingName)
        .map(applyToBuilding);
    return () => undoFunctions.forEach(undo => undo());
}

/**
 * apply(target) puts the effect on a settlement or character, and returns a function that undoes exactly that.
 * It returns nothing if there is nothing to undo: the change is permanent, or it goes away by itself.
 *
 * Don't store anything about the target on the bonus, as one bonus can be applied to many targets.
 * Use target.activateBonus(bonus) and target.deactivateBonus(bonus), which keep track of the undo function.
 */
export class Bonus {
    constructor(props) {
        this.name = props.name;
        this.origin = props.origin;
        this.timeLimit = props.timeLimit;
        this.timer = props.timer;
    }
    setOrigin(origin, rename=true) {
        this.origin = origin;
        this.name = `${this.name}${this.origin ? ` from ${this.origin}` : ''}`
    }
    apply(target) {
        throw Error("you forgot to define this on the subclass");
    }
    getEffect() {
        throw Error("you forgot to define this on the subclass");
    }
};

/** Remembers how to undo the bonuses that are active on one settlement or character. */
export class ActiveBonuses {
    constructor(target) {
        this.target = target;
        this.undoFunctions = new Map(); // bonus -> function, or undefined if there is nothing to undo
    }
    activate(bonus) {
        if (this.undoFunctions.has(bonus)) {
            throw Error(`${bonus.name} is already active`);
        }
        this.undoFunctions.set(bonus, bonus.apply(this.target));
    }
    deactivate(bonus) {
        if (!this.undoFunctions.has(bonus)) {
            throw Error(`${bonus.name} is not active`);
        }
        const undo = this.undoFunctions.get(bonus);
        this.undoFunctions.delete(bonus);
        if (undo) {
            undo();
        }
    }
}

export class SettlementBonus extends Bonus {
    constructor(props) {
        super(props);
        this.buildingName = props.building || null; // For bonuses that change one kind of building
    }
    /** Why it would do nothing in this settlement, or null. E.g. research for a building that its terrain doesn't have. */
    whyUseless(settlement) {
        const name = this.buildingName;
        return name && !settlement.getBuildingByName(name) ? `${settlement.name} can't have a ${name}` : null;
    }
};

export class SimpleSettlementModifier extends SettlementBonus {
    constructor(props) {
        props.name = props.name || `${props.variableHumanReadable || props.variableAccessor} bonus` // The name that the player sees
        super(props);
        this.amount = props.amount;
        this.variableAccessor = props.variableAccessor;
        this.variableHumanReadable = props.variableHumanReadable || null;
        this.type = props.type || multiplication;
        if (!this.variableAccessor || !this.amount) {
            throw Error("missing props")
        }
    }
    getVariable(settlement) {
        return settlement[this.variableAccessor];
    }
    apply(settlement) {
        const amountProps = this.amount instanceof Variable ? {variable: this.amount} : {startingValue: this.amount};
        return addModifier(this.getVariable(settlement), {...amountProps, name: this.name, type: this.type});
    }
    getEffectText() {
        const amount = this.amount instanceof Variable ? this.amount.currentValue : this.amount;
        return describeModifier(this.variableHumanReadable || this.variableAccessor, amount, this.type);
    }
};


export class GeneralProductivityBonus extends SimpleSettlementModifier {
    constructor(props) {
        super({...props, variableAccessor: "generalProductivity", variableHumanReadable: "productivity"});
    }
};

/** Changes how much coal everyone needs to keep warm */
export class CoalDemandBonus extends SimpleSettlementModifier {
    constructor(props) {
        super({...props, variableAccessor: "coalDemand", variableHumanReadable: "coal demand"});
    }
    getVariable(settlement) {
        return settlement.popDemands.coal.idealAmount;
    }
};

export class HealthBonus extends SimpleSettlementModifier {
    constructor(props) {
        super({...props, variableAccessor: "health", variableHumanReadable: "health"});
    }
};

export class HappinessBonus extends SimpleSettlementModifier {
    constructor(props) {
        super({...props, variableAccessor: "happiness", variableHumanReadable: "happiness"});
    }
};

export class LocalLegitimacyBonus extends SimpleSettlementModifier {
    constructor(props) {
        super({...props, variableAccessor: "localLegitimacy", variableHumanReadable: "local legitimacy"});
    }
};

export class SpecificBuildingProductivityBonus extends SettlementBonus {
    constructor(props) {
        super(props);
        this.buildingName = props.building;
        this.name = props.name || `${this.buildingName} productivity bonus`;
        this.amount = props.amount;
    }
    apply(settlement) {
        return applyToBuildings(settlement, this.buildingName, building =>
            addModifier(building.productivity, {startingValue: this.amount, name: this.name, type: multiplication})
        );
    }
    getEffectText() {
        return describeChange(`productivity of ${this.buildingName}`, this.amount);
    }
};

/** Efficiency means fewer input resources for the same output, it doesn't change the output itself */
export class SpecificBuildingEfficiencyBonus extends SettlementBonus {
    constructor(props) {
        super(props);
        this.buildingName = props.building;
        this.name = props.name || `${this.buildingName} efficiency bonus`;
        this.amount = props.amount;
    }
    apply(settlement) {
        return applyToBuildings(settlement, this.buildingName, building =>
            addModifier(building.efficiency, {startingValue: this.amount, name: this.name, type: multiplication})
        );
    }
    getEffectText() {
        return describeChange(`efficiency of ${this.buildingName}`, this.amount);
    }
};

export class SpecificBuildingMaxSizeBonus extends SettlementBonus {
    constructor(props) {
        super(props);
        this.buildingName = props.building;
        this.name = props.name || `${this.buildingName} max size bonus`;
        this.amount = props.amount;
    }
    apply(settlement) {
        return applyToBuildings(settlement, this.buildingName, building => {
            if (!building.size.max) {
                building.size.max = new Variable({startingValue: 0});
            }
            return addModifier(building.size.max, {startingValue: this.amount, name: this.name, type: addition});
        });
    }
    getEffectText() {
        return describeChange(`maximum size of ${this.buildingName}`, this.amount, false);
    }
};

/** Permanent change of one building: `building` is its id, which is its name unless the settlement has two of the kind */
export class SpecificBuildingChangeSizeBonus extends SettlementBonus {
    constructor(props) {
        super(props);
        this.buildingName = props.building;
        this.name = props.name || `${this.buildingName} change size bonus`;
        this.displayName = props.displayName || this.buildingName; // What the player sees, e.g. Wooden Huts for the Mud Huts
        this.amount = props.amount;
    }
    apply(settlement) {
        let building = settlement.getBuildingById(this.buildingName); // One building, not all of its kind
        const workers = () => building.filledJobs ? building.filledJobs.currentValue : 0;
        const workersBefore = workers();
        building.forceNewSize(Math.max(0, building.size.currentValue + this.amount));
        if (workers() < workersBefore) {
            settlement.recordJobsLostAsSmaller(building, workersBefore - workers()); // The message log says so
        }
        settlement.adjustJobsIfNeeded(); // For auto-assign: those who lost their job get another one
    }
    getEffectText() {
        return describeChange(`size of ${this.displayName}`, this.amount, false);
    }
};

/** Permanent change */
export class UnlockBuildingBonus extends SettlementBonus {
    constructor(props) {
        super(props);
        this.buildingName = props.building;
        this.name = props.name || `unlock ${this.buildingName}`;
    }
    apply(settlement) {
        for (const building of settlement.resourceBuildings) {
            if (building.name === this.buildingName) {
                building.unlocked = true;
            }
        }
    }
    getEffectText() {
        return `Unlock ${this.buildingName}`;
    }
    /** What its workers need, as in the settlement (open question 44), or null */
    getInputsText(settlement) {
        const building = settlement.resourceBuildings.find(({ name }) => name === this.buildingName);
        return building ? building.getInputsText() : null;
    }
    whyUseless(settlement) {
        return super.whyUseless(settlement)
            || (settlement.resourceBuildings.filter(({ name }) => name === this.buildingName).every(({ unlocked }) => unlocked)
                ? `${settlement.name} already has a ${this.buildingName}` : null);
    }
};

/** Permanent change */
export class UnlockBuildingUpgradeBonus extends SettlementBonus {
    constructor(props) {
        super(props);
        this.upgradeName = props.upgrade;
        this.buildingName = props.building;
        this.name = props.name || `${props.upgrade}`;
    }
    apply(settlement) {
        for (const building of settlement.resourceBuildings.filter(building => building.name === this.buildingName)) {
            building.upgrades.find(upgrade => upgrade.name === this.upgradeName).unlocked = true;
        }
    }
    /** @param settlement if given, the building is named as the player sees it there: Wooden Huts after the first upgrade of the Mud Huts */
    getEffectText(settlement = null) {
        const building = settlement && settlement.resourceBuildings.find(({ name }) => name === this.buildingName);
        return `Unlock the upgrade of the ${building ? building.displayName : this.buildingName} to ${this.upgradeName}`;
    }
    /** What the workers would need after the upgrade, if it changes that (open question 44), or null */
    getInputsText(settlement) {
        const building = settlement.resourceBuildings.find(({ name }) => name === this.buildingName);
        const upgrade = building && building.upgrades.find(({ name }) => name === this.upgradeName);
        const changesInputs = upgrade && upgrade.changes.some(change => change.newResources);
        return changesInputs ? building.getInputsText(upgrade) : null;
    }
};

export class ChangePriceBonus extends SettlementBonus {
    constructor(props) {
        super(props);
        this.resource = props.resource;
        this.amount = props.amount;
        this.name = props.name || `Change price of ${this.resource.name}`;
    }
    apply(settlement) {
        const modifier = new VariableModifier({name: this.name, startingValue: this.amount, type:multiplication});
        settlement.addLocalPriceModifier(this.resource, modifier);
        return () => settlement.removeLocalPriceModifier(this.resource, modifier);
    }
    getEffectText() {
        return describeChange(`price of ${this.resource.name}`, this.amount);
    }
};

/** Permanent change */
export class AddNewBuildingBonus extends SettlementBonus {
    constructor(props) {
        super(props);
        this.buildingType = props.buildingType;
        this.name = props.name || `Add ${this.buildingType.name} to the settlement`;
        this.id = props.id; // Needed if the settlement already has one of this kind
        this.displayName = props.displayName; // What the player sees, if not the name of the kind
        this.size = props.size || 0;
        this.unlocked = props.unlocked || false;
    }
    apply(settlement) {
        settlement.addBuilding(new this.buildingType({id: this.id, ...(this.displayName ? {displayName: this.displayName} : {}), startingSize: this.size, unlocked: this.unlocked, productivityModifiers: [], resourceStorages: settlement.resourceStorages}));
    }
    getEffectText() {
        return `Add ${this.displayName || this.buildingType.name} size ${this.size} to the settlement`;
    }
};


export class TemporaryModifierBonus extends SettlementBonus {
    constructor(props) {
        props.name = props.name || `temporary ${props.variable} bonus`;
        super(props);
        this.amount = props.amount;
        this.variableAccessor = props.variableAccessor;
        this.variableHumanReadable = props.variableHumanReadable || null;
        this.type = props.type || addition; // Not sure this works properly besides addition
        this.duration = props.duration;
        if (!this.variableAccessor || !this.duration || !this.amount) {
            throw Error("missing props")
        }
    }
    apply(settlement) {
        const {name, amount, type, duration} = this;
        addFadingModifier(settlement[this.variableAccessor], {name, amount, type, duration, timer: settlement.gameClock});
        // No undo function: an event often only lasts a day, but its effect should last the full duration
    }
    getEffectText() {
        const name = this.variableHumanReadable || this.variableAccessor;
        return `${describeModifier(name, this.amount, this.type)} for up to ${this.duration} days`;
    }
};

export class TemporaryHappinessBonus extends TemporaryModifierBonus {
    constructor(props) {
        super({...props, variableAccessor: 'happiness'})
    }
}

export class TemporaryHealthBonus extends TemporaryModifierBonus {
    constructor(props) {
        super({...props, variableAccessor: 'health'})
    }
}

export class TemporaryLocalLegitimacyBonus extends TemporaryModifierBonus {
    constructor(props) {
        super({...props, variableAccessor: 'localLegitimacy', variableHumanReadable: "local legitimacy"})
    }
}

export class TemporaryGeneralProductivityBonus extends TemporaryModifierBonus {
    constructor(props) {
        super({...props, variableAccessor: "generalProductivity", variableHumanReadable: "productivity"});
    }
};


/** Permanent change */
export class ChangePopulationBonus extends SettlementBonus {
    constructor(props) {
        super(props);
        this.name = props.name || `Change population bonus`;
        this.amount = props.amount;
    }
    apply(settlement) {
        // To the base value: the current value already has the growth of today, which would then be counted twice
        const population = settlement.populationSizeInternal;
        const change = Math.max(this.amount, -ChangePopulationBonus.countDeaths(settlement, -this.amount));
        population.setNewBaseValue(population.baseValue + change, this.name);
    }
    /**
     * How many of `number` people can die: never more than there are. A part of a person is always left, so the
     * population never gets to 0, which homelessness is divided by. `alreadyDead` died earlier in the same event.
     */
    static countDeaths(settlement, number, alreadyDead = 0) {
        const canDie = Math.ceil(settlement.populationSizeInternal.baseValue) - 1;
        return Math.max(0, Math.min(number, canDie - alreadyDead));
    }
    getEffectText() {
        return describeChange('population of the settlement', this.amount, false);
    }
};

/////////////////////////////////////////////////////
/////////////////////////////////////////////////////
// Character Bonuses ////////////////////////////////
/////////////////////////////////////////////////////
/////////////////////////////////////////////////////

export class CharacterBonus extends Bonus {}

export class SimpleCharacterModifier extends CharacterBonus {
    constructor(props) {
        props.name = props.name || `${props.variableHumanReadable || props.variableAccessor} bonus` // The name that the player sees
        super(props);
        this.amount = props.amount;
        this.variableAccessor = props.variableAccessor;
        this.variableHumanReadable = props.variableHumanReadable || null;
        this.type = props.type || multiplication;
        if (!this.variableAccessor || !this.amount) {
            throw Error("missing props")
        }
    }
    apply(character) {
        return addModifier(character[this.variableAccessor], {startingValue: this.amount, name: this.name, type: this.type});
    }
    getEffectText() {
        return describeModifier(this.variableHumanReadable || this.variableAccessor, this.amount, this.type);
    }
};

export class LegitimacyBonus extends SimpleCharacterModifier {
    constructor(props) {
        super({...props, variableAccessor: "legitimacy", variableHumanReadable: "legitimacy"});
    }
};

export class StrategyBonus extends SimpleCharacterModifier {
    constructor(props) {
        super({...props, variableAccessor: "strategy", variableHumanReadable: "strategy"});
    }
};

export class DiplomacyBonus extends SimpleCharacterModifier {
    constructor(props) {
        super({...props, variableAccessor: "diplomacy", variableHumanReadable: "diplomacy"});
    }
};

export class AdministrationBonus extends SimpleCharacterModifier {
    constructor(props) {
        super({...props, variableAccessor: "administration", variableHumanReadable: "administration"});
    }
};

export class TemporaryCharacterBonus extends CharacterBonus {
    constructor(props) {
        props.name = props.name || `temporary ${props.variable} bonus`;
        super(props);
        this.amount = props.amount;
        this.variableAccessor = props.variableAccessor;
        this.type = props.type || addition; // Not sure this works properly besides addition
        this.duration = props.duration;
        this.timer = props.timer;
        if (!this.variableAccessor || !this.timer || !this.duration || !this.amount) {
            throw Error("missing props")
        }
    }
    apply(character) {
        addFadingModifier(character[this.variableAccessor], this);
        // No undo function, it removes itself after the full duration
    }
    getEffectText() {
        return `${describeModifier(this.variableAccessor, this.amount, this.type)} for up to ${this.duration} days`;
    }
};

export class TemporaryLegitimacyBonus extends TemporaryCharacterBonus {
    constructor(props) {
        super({...props, variableAccessor: "legitimacy", variableHumanReadable: "legitimacy"});
    }
};
