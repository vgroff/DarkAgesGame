import { VariableModifier, Variable, multiplication, addition, division, subtraction } from "../UIUtils";
import { percentagize, roundNumber, titleCase } from "../utils";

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
        props.name = props.name || `${props.variableAccessor} bonus`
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
        let amount = this.amount instanceof Variable ? this.amount.currentValue : this.amount;
        let name = this.variableHumanReadable || this.variableAccessor;
        let numberText;
        if (this.type === multiplication) {
            numberText = percentagize(amount) + "%";
        } else if (this.type === addition) {
            numberText = roundNumber(amount, 2);
        }
        return `${titleCase(name)} changed by ${numberText} `;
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
        let percentage = percentagize(this.amount)
        return `Increase productivity of ${this.buildingName} by ${percentage}%`;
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
        let percentage = percentagize(this.amount)
        return `Increase efficiency of ${this.buildingName} by ${percentage}%`;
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
        return `Increase maximum size of ${this.buildingName} by ${this.amount}`;
    }
};

/** Permanent change */
export class SpecificBuildingChangeSizeBonus extends SettlementBonus {
    constructor(props) {
        super(props);
        this.buildingName = props.building;
        this.name = props.name || `${this.buildingName} change size bonus`;
        this.amount = props.amount;
    }
    apply(settlement) {
        let building = settlement.getBuildingByName(this.buildingName);
        building.forceNewSize(Math.max(0, building.size.currentValue + this.amount));
    }
    getEffectText() {
        return `Change size of ${this.buildingName} by ${this.amount}`;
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
        let building = settlement.resourceBuildings.find(building => building.name === this.buildingName)
        let upgrade = building.upgrades.find(upgrade => upgrade.name === this.upgradeName)
        upgrade.unlocked = true;
    }
    getEffectText() {
        return `Unlock building upgrade ${this.upgradeName}`;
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
        let percentage = percentagize(this.amount)
        return `Change price of ${this.resource.name} by ${percentage}%`;
    }
};

/** Permanent change */
export class AddNewBuildingBonus extends SettlementBonus {
    constructor(props) {
        super(props);
        this.buildingType = props.buildingType;
        this.name = props.name || `Add ${this.buildingType.name} to the settlement`;
        this.size = props.size || 0;
        this.unlocked = props.unlocked || false;
    }
    apply(settlement) {
        settlement.addBuilding(new this.buildingType({startingSize: this.size, unlocked: this.unlocked, productivityModifiers: [], resourceStorages: settlement.resourceStorages}));
    }
    getEffectText() {
        return `Add ${this.buildingType.name} size ${this.size} to the settlement`;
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
        let name = this.variableHumanReadable || this.variableAccessor;
        let numberText;
        if (this.type === multiplication) {
            numberText = percentagize(this.amount) + '%';
        } else if (this.type === addition) {
            numberText = roundNumber(this.amount, 2);
        }
        return `${titleCase(name)} changed by ${numberText} for up to ${this.duration} days`;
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
        settlement.populationSizeInternal.setNewBaseValue(settlement.populationSizeInternal.currentValue + this.amount, this.name);
    }
    getEffectText() {
        return `Change population of settlement by ${this.amount}`;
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
        props.name = props.name || `${props.variableAccessor} bonus`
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
        let name = this.variableHumanReadable || this.variableAccessor;
        let numberText;
        if (this.type === multiplication) {
            numberText = percentagize(this.amount) + "%";
        } else if (this.type === addition) {
            numberText = roundNumber(this.amount, 2);
        }
        return `${titleCase(name)} changed by ${numberText} `;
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
        let name = this.variableAccessor;
        let numberText;
        if (this.type === multiplication) {
            numberText = percentagize(this.amount) + '%';
        } else if (this.type === addition) {
            numberText = roundNumber(this.amount, 2);
        }
        return `${titleCase(name)} changed by ${numberText} for up to ${this.duration} days`;
    }
};

export class TemporaryLegitimacyBonus extends TemporaryCharacterBonus {
    constructor(props) {
        super({...props, variableAccessor: "legitimacy", variableHumanReadable: "legitimacy"});
    }
};
