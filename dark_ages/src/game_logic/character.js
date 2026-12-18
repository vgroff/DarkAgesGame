import { chooseRandomly } from "./rolling";
import { daysInYear } from "./seasons";
import { ActiveBonuses, AdministrationBonus, CharacterBonus, HealthBonus, DiplomacyBonus, GeneralProductivityBonus, LegitimacyBonus, SettlementBonus, SpecificBuildingProductivityBonus, StrategyBonus, HappinessBonus, TemporaryLegitimacyBonus, SimpleSettlementModifier } from "./settlement/bonus";
import { Apothecary, Brewery, Church, HuntingCabin, Library, LumberjacksHut, WeaponMaker } from "./settlement/building";
import { addition, Cumulator, division, max, multiplication, Variable, VariableModifier } from "./UIUtils";
import { SumAggModifier } from "./variable/sumAgg";
import { createResearchTree } from "./settlement/research";
import { bankingOrder } from "./settlement/allocation";
import { Resources } from "./settlement/resource";
import { Logger } from "./logger";

export class Faction {
    constructor(props) {
        this.name = props.name || "Unnamed Faction";
        this.leader = props.leader;
        this.gameClock = props.gameClock;
        if (!this.leader) {
            throw Error("faction should be created by it's leader");
        }
        this.members = [this.leader];
        this.tentativelyChanged = false;
        this.numPrivilegesAllowed = 4;
        // Faction-level research tree. One shared tree for all member settlements.
        // Player interacts with this; bonuses propagate to all member settlements.
        this.researchTree = createResearchTree();
        this.privileges = [
            {
                num: 4,
                name: "noble privileges",
                traits: [
                    new Trait({name: "small nobility", effects: [
                        new LegitimacyBonus({amount: 0.15, type:addition}),
                        new GeneralProductivityBonus({amount: 0.975, type:multiplication}),
                    ]}),
                    new Trait({name: "extensive nobility", effects: [
                        new LegitimacyBonus({amount: 0.3, type:addition}),
                        new GeneralProductivityBonus({amount: 0.95, type:multiplication}),
                    ]}),
                    new Trait({name: "noble privileges", effects: [
                        new LegitimacyBonus({amount: 0.45, type:addition}),
                        new GeneralProductivityBonus({amount: 0.925, type:multiplication}),               
                    ]}),
                    new Trait({name: "extensive noble privileges", effects: [
                        new LegitimacyBonus({amount: 0.6, type:addition}),
                        new GeneralProductivityBonus({amount: 0.90, type:multiplication}),               
                    ]})
                ]
            },
            {
                name: "citizen privileges",
                num: 0,
                traits: [new Trait({name: "sunday afternoons off", effects: [
                    new HappinessBonus({amount: 1.075, type:multiplication}),
                    new GeneralProductivityBonus({amount: 0.98, type:multiplication}),
                ]})]
            },
            {
                name: "clergy privileges",
                num: 0,
                traits: [new Trait({name: "longer services", effects: [
                    new HappinessBonus({amount: 1.05, type:multiplication}),
                    new SpecificBuildingProductivityBonus({amount: 1.35, building: Church.name}),
                    new GeneralProductivityBonus({amount: 0.98, type:multiplication}),
                ]})]
            }
        ];
        this.timerMessage = "Need to confirm changes to faction privileges";
        this.totalMarketIncome = new SumAggModifier({
            name: "Total market income", aggregate: this, keys: [["settlements"], ["market", "netMarketIncome"]], type: addition
        });
        this.totalAutoSellIncome = new SumAggModifier({
            name: "Total auto-sell overflow income", aggregate: this, keys: [["settlements"], ["market", "totalAutoSellIncome"]], type: addition
        });
        this.treasury = new Cumulator({name: 'Treasury', startingValue: 0, timer: this.gameClock,
            timerPriority: bankingOrder.treasury,
            modifiers: [this.totalMarketIncome, this.totalAutoSellIncome]
        });
        this.bankrupt = new Variable({name: 'bankruptcy (binary)', startingValue: 0});
        // You can't spend past 0 (questions 35 and 58): purchases stop at the gold of the treasury plus today's income from
        // sales and overflow. If they would cost more, each gets the same part, and the rest waits for the next days.
        this.treasuryAtStartOfDay = new Variable({name: 'gold in the treasury before today\'s trade', startingValue: 0});
        this.goldForPurchases = new Variable({name: 'gold that can pay for purchases today', startingValue: 0, min: new Variable({name: 'zero', startingValue: 0}), modifiers: [
            new VariableModifier({variable: this.treasuryAtStartOfDay, type: addition}),
            new SumAggModifier({name: 'Income from sales', aggregate: this, keys: [['settlements'], ['market', 'totalSellIncome']], type: addition}),
            new SumAggModifier({name: 'Income from overflow', aggregate: this, keys: [['settlements'], ['market', 'totalAutoSellIncome']], type: addition}),
        ]});
        this.wantedPurchaseCosts = new Variable({name: 'cost of all the purchases that you want today', startingValue: 0, modifiers: [
            new SumAggModifier({name: 'Cost of purchases', aggregate: this, keys: [['settlements'], ['market', 'totalWantedBuyCosts']], type: addition}),
            new VariableModifier({variable: new Variable({name: 'at least a thousandth of a gold, so that nothing is divided by 0', startingValue: 0.001}),
                type: max, customPriority: 10}),
        ]});
        this.shareOfPurchasesPaid = new Variable({name: 'part of the purchases that the gold can pay', startingValue: 0, max: new Variable({name: 'all of them', startingValue: 1}), modifiers: [
            new VariableModifier({variable: this.goldForPurchases, type: addition}),
            new VariableModifier({variable: this.wantedPurchaseCosts, type: division}),
        ]});
        this.treasury.subscribe(() => {
            this.updateBankruptcy();
            this.treasuryAtStartOfDay.setNewBaseValue(this.treasury.baseValue, 'in the treasury, before today\'s sales and purchases');
        });
    }
    /** All settlements of all members */
    get settlements() {
        return this.members.flatMap(member => member.settlements);
    }
    /** Has to be called when a member gains or loses a settlement */
    settlementsChanged() {
        this.totalMarketIncome.resubscribeToVariables();
        this.totalAutoSellIncome.resubscribeToVariables();
        [this.goldForPurchases, this.wantedPurchaseCosts].forEach(variable => variable.modifiers
            .filter(modifier => modifier instanceof SumAggModifier).forEach(modifier => modifier.resubscribeToVariables()));
    }
    updateBankruptcy() {
        // A tiny tolerance: purchases spend exactly what there is, which can end a hair below 0 by rounding
        if (this.treasury.baseValue < -1e-9 && this.bankrupt.currentValue === 0) {
            Logger.warn('Faction went bankrupt', { faction: this.name, treasury: this.treasury.baseValue });
            this.bankrupt.setNewBaseValue(1, 'treasury is negative');
        } else if (this.treasury.baseValue > 0 && this.bankrupt.currentValue !== 0) {
            Logger.info('Faction recovered from bankruptcy', { faction: this.name, treasury: this.treasury.baseValue });
            this.bankrupt.setNewBaseValue(0, 'treasury is positive');
        }
    }
    /**
     * For one-off income and costs. Regular income should be a modifier of the treasury, so that its tooltip shows it.
     * @param {number} amount can be negative, and can leave the treasury negative (bankrupt)
     * @param {string} reason
     */
    addToTreasury(amount, reason) {
        Logger.debug('Treasury: one-off change', { faction: this.name, amount, reason, day: this.gameClock.currentValue });
        this.treasury.setNewBaseValue(this.treasury.baseValue + amount, reason);
    }
    changePrivilegeTentatively(privilegeIndex, change) {
        let numExistingPrivileges = this.getNumPrivileges();
        if (numExistingPrivileges + change > this.numPrivilegesAllowed) {
            return;
        }
        if (!this.tentativelyChanged) {
            this.oldPrivilegeNums = this.privileges.map(privilege => privilege.num);
            this.tentativelyChanged = true;
            this.gameClock.forceStopTimer(this.timerMessage)
        }
        this.privileges[privilegeIndex].num += change;
        if (this.tentativelyChanged) {
            // Check if equal to oldPrivilegeNums and if so set tentativelyChanged to false
            const changedPrivileges = this.privileges.filter((privilege, i) => privilege.num !== this.oldPrivilegeNums[i]);
            if (changedPrivileges.length === 0) {
                this.tentativelyChanged = false;
                this.gameClock.unforceStopTimer(this.timerMessage)
            }
        }
        this.updatePrivileges();
    }
    confirmPrivilegeChanges() {
        if (!this.tentativelyChanged) {
            return;
        }
        Logger.info('Faction privilege changes confirmed', { faction: this.name, privileges: this.privileges.map(p => ({ name: p.name, num: p.num })) });
        let legitimacyMalus = new TemporaryLegitimacyBonus({name: "Changed privileges recently", amount: -0.05, duration:daysInYear*5, timer: this.gameClock, type: addition});
        this.leader.activateBonus(legitimacyMalus);
        this.tentativelyChanged = false;
        this.gameClock.unforceStopTimer(this.timerMessage)
    }
    getNumPrivileges() {
        return this.privileges.reduce((prev, curr) => prev + curr.num, 0);
    }
    joinFaction(member) {
        if (this.members.includes(member)) {
            return;
        }
        this.members.push(member);
        this.settlementsChanged();
        member.settlements.forEach(settlement => this.learnResearchOf(settlement));
        this.settlements.forEach(settlement => this.shareResearch(settlement));
    }
    leaveFaction(member) {
        this.members = this.members.filter(other => other !== member);
        this.settlementsChanged();
    }
    updatePrivileges() {
        // need to update every member
        this.members.forEach(member => member.updateFactionTraits());
    }
    getTraits() {
        this.lastTraits = this.privileges.reduce((prev, curr) => {
            if (curr.num > 0) {
                prev.push(curr.traits[curr.num - 1]);
            }
            return prev;
        }, []);
        return this.lastTraits;
    }
    getText(extensive=false) {
        let text = [`Faction ${this.name} has the following traits:`];
        let traits = this.lastTraits ? this.lastTraits : this.getTraits();
        text = text.concat(traits ? traits.map(trait => extensive ? trait.getText() : trait.name).flat() : ['']);
        return text;
    }


    /**
     * Get the total pooled research points across all member settlements.
     * Returns the sum of each settlement's research resource storage baseValue.
     */
    getTotalResearch() {
        return this.settlements.reduce((total, settlement) => {
            const rs = settlement.resourceStorages.find(r => r.resource === Resources.research);
            return total + (rs ? rs.amount.baseValue : 0);
        }, 0);
    }

    /**
     * Returns true if the faction can afford the research cost from the pooled pool.
     */
    canResearch(research) {
        if (research.researched) return false;
        // Check sequential unlock: find the category and ensure previous item is researched
        for (const [, researchList] of Object.entries(this.researchTree)) {
            const idx = researchList.indexOf(research);
            if (idx > 0 && !researchList[idx - 1].researched) return false;
            if (idx !== -1) break;
        }
        return this.getTotalResearch() >= research.researchCost;
    }

    /**
     * Activate a research item:
     * 1. Deduct cost proportionally from all member settlements' research storage.
     * 2. Mark the faction research item as researched.
     * 3. Apply bonuses to all member settlements by activating the matching item
     *    in each settlement's internal research tree (by name lookup).
     */
    activateResearch(research) {
        if (!this.canResearch(research)) return;
        const settlements = this.settlements;
        const totalResearch = this.getTotalResearch();
        const cost = research.researchCost;

        Logger.info(`Research activated: ${research.name}`, { cost, totalResearch, faction: this.name });

        // Deduct proportionally from each settlement's research storage
        settlements.forEach(settlement => {
            const rs = settlement.resourceStorages.find(r => r.resource === Resources.research);
            if (!rs) return;
            const proportion = totalResearch > 0 ? rs.amount.baseValue / totalResearch : 0;
            const deduction = cost * proportion;
            if (deduction > 0) {
                rs.oneOffDemand(deduction, `research ${research.name}`);
            }
        });

        // Mark faction research as done
        research.researched = true;

        settlements.forEach(settlement => this.shareResearch(settlement));
    }

    /**
     * A settlement that joins brings its research along: the faction learns what only the settlement has, for free.
     * Call shareResearch() for all settlements afterwards, so that the others get it too.
     */
    learnResearchOf(settlement) {
        for (const own of Object.values(settlement.research).flat().filter(({ researched }) => researched)) {
            Object.values(this.researchTree).flat().find(({ name }) => name === own.name).researched = true;
        }
    }
    /**
     * Gives a settlement the bonuses of everything that the faction has researched. Settlement.research remembers what
     * it already has, so nothing is applied twice.
     */
    shareResearch(settlement) {
        for (const research of Object.values(this.researchTree).flat().filter(({ researched }) => researched)) {
            const own = Object.values(settlement.research).flat().find(({ name }) => name === research.name);
            if (!own.researched) {
                own.researchBonuses.forEach(bonus => settlement.activateBonus(bonus));
                own.researched = true;
            }
        }
    }

    /** Rebels start with what the faction that they leave knows */
    copyResearchOf(faction) {
        Object.values(faction.researchTree).flat().filter(({ researched }) => researched).forEach(({ name }) => {
            Object.values(this.researchTree).flat().find(research => research.name === name).researched = true;
        });
    }
}

export class Culture {
    constructor(props) {
        this.name = props.name;
        if (!this.name) {
            throw Error("Culture needs name");
        }
    }
    getTraits() {
        throw Error("abstract class")
    }
    getText(extensive=false) {
        let text = [`Culture ${this.name} has following traits:`];
        let traits = this.lastTraits ? this.lastTraits : this.getTraits()
        text = text.concat(traits ? traits.map(trait => extensive ? trait.getText() : trait.name).flat() : [''])
        return text;
    }
}

export class Celtic extends Culture {
    constructor(props) {
        super({...props, name: "celtic"})
    }  
    getTraits() {
        this.lastTraits = [
            new Trait({name: "elected kings", effects: [new LegitimacyBonus({amount:0.95, type:multiplication})]}),
            new Trait({name: "druidic traditions", effects: [
                new SpecificBuildingProductivityBonus({amount:1.25, building:Apothecary.name, type:multiplication}),
                new HealthBonus({amount:1.03, type:multiplication})
            ]}),
            new Trait({name: "foresters", effects: [
                new SpecificBuildingProductivityBonus({amount:1.15, building:LumberjacksHut.name, type:multiplication}),
                new SpecificBuildingProductivityBonus({amount:1.1, building:HuntingCabin.name, type:multiplication})
            ]}),
        ]
        return this.lastTraits;
    }
}

export class Roman extends Culture {
    constructor(props) {
        super({...props, name: "roman"})
    }  
    getTraits() {
        this.lastTraits = [
            new Trait({name: "dying empire", effects: [new LegitimacyBonus({amount:0.95, type:multiplication})]}),
            new Trait({name: "obsolete military tactics", effects: [new StrategyBonus({amount:0.85, type:multiplication})]}),
            new Trait({name: "academic traditions", effects: [
                new SpecificBuildingProductivityBonus({amount:1.2, building:Library.name, type:multiplication}),
            ]}),
            new Trait({name: "roman plumbing", effects: [
                new HealthBonus({amount:1.05, type:multiplication}),
            ]}),
            new Trait({name: "rhetorical training", effects: [
                new DiplomacyBonus({amount:1.1, type:multiplication}),
            ]}),
        ]
        return this.lastTraits;
    }
}

export class Byzantine extends Culture {
    constructor(props) {
        super({...props, name: "byzantine"})
    }
    getTraits() {
        this.lastTraits = [
            new Trait({name: "state bureaucracy", effects: [
                new AdministrationBonus({amount: 0.15, type: addition})
            ]}),
            new Trait({name: "merchant civilisation", effects: [
                new SimpleSettlementModifier({variableAccessor: "tradeFactor", amount: 1.2, type: multiplication, variableHumanReadable: "trade factor"})
            ]}),
            new Trait({name: "incessant infighting", effects: [
                new SimpleSettlementModifier({variableAccessor: "rebellionSupport", amount: 1.5, type: multiplication, variableHumanReadable: "rebellion support"})
            ]}),
        ];
        return this.lastTraits;
    }
}

export class Germanic extends Culture {
    constructor(props) {
        super({...props, name: "germanic"})
    }
    getTraits() {
        this.lastTraits = [
            new Trait({name: "modern tactics", effects: [
                new StrategyBonus({amount: 1.15, type: multiplication})
            ]}),
            new Trait({name: "bane of the empire", effects: [
                new LegitimacyBonus({amount: 0.05, type: addition})
            ]}),
            new Trait({name: "barracks emperors", effects: [
                new SimpleSettlementModifier({variableAccessor: "rebellionSupport", amount: 2.0, type: multiplication, variableHumanReadable: "rebellion support"})
            ]}),
            new Trait({name: "hunters", effects: [
                new SpecificBuildingProductivityBonus({amount: 1.2, building: HuntingCabin.name, type: multiplication})
            ]}),
            new Trait({name: "good brewers", effects: [
                new SpecificBuildingProductivityBonus({amount: 1.15, building: Brewery.name, type: multiplication})
            ]}),
            new Trait({name: "decentralised administration", effects: [
                new AdministrationBonus({amount: 0.9, type: multiplication})
            ]}),
        ];
        return this.lastTraits;
    }
}

export class Viking extends Culture {
    constructor(props) {
        super({...props, name: "viking"})
    }
    getTraits() {
        this.lastTraits = [
            new Trait({name: "warrior society", effects: [
                new StrategyBonus({amount: 1.25, type: multiplication}),
                new GeneralProductivityBonus({amount: 0.93, type: multiplication})
            ]}),
            new Trait({name: "legitimacy through blood", effects: [
                new LegitimacyBonus({amount: -0.08, type: addition})
            ]}),
            new Trait({name: "feared", effects: [
                new SimpleSettlementModifier({variableAccessor: "tradeFactor", amount: 0.8, type: multiplication, variableHumanReadable: "trade factor"})
            ]}),
            new Trait({name: "weaponsmiths", effects: [
                new SpecificBuildingProductivityBonus({amount: 1.35, building: WeaponMaker.name, type: multiplication})
            ]}),
        ];
        return this.lastTraits;
    }
}

export const Cultures = {
    Celtic: Celtic,
    Roman: Roman,
    Byzantine: Byzantine,
    Germanic: Germanic,
    Viking: Viking,
};

export function copyCulture(character) {
    let culture = Object.values(Cultures).filter(culture => character.culture instanceof culture)[0];
    return new culture();
}

// ── Religion System ────────────────────────────────────────────────────────────

export class Religion {
    constructor(props) {
        this.name = props.name;
        if (!this.name) {
            throw Error("Religion needs name");
        }
    }
    getTraits() {
        throw Error("abstract class");
    }
    getText(extensive=false) {
        let text = [`Religion ${this.name} has following traits:`];
        let traits = this.lastTraits ? this.lastTraits : this.getTraits();
        text = text.concat(traits ? traits.map(trait => extensive ? trait.getText() : trait.name).flat() : ['']);
        return text;
    }
}

export class CelticPagan extends Religion {
    constructor(props) {
        super({...props, name: "celtic pagan"});
    }
    getTraits() {
        this.lastTraits = [
            new Trait({name: "personal gods", effects: [
                new HappinessBonus({amount: 1.05, type: multiplication})
            ]}),
            new Trait({name: "decentralised religion", effects: [
                new SpecificBuildingProductivityBonus({amount: 0.85, building: Church.name, type: multiplication})
            ]}),
        ];
        return this.lastTraits;
    }
}

export class GermanPagan extends Religion {
    constructor(props) {
        super({...props, name: "german pagan"});
    }
    getTraits() {
        // Identical effects to CelticPagan — kept as separate class for future divergence
        this.lastTraits = [
            new Trait({name: "personal gods", effects: [
                new HappinessBonus({amount: 1.05, type: multiplication})
            ]}),
            new Trait({name: "decentralised religion", effects: [
                new SpecificBuildingProductivityBonus({amount: 0.85, building: Church.name, type: multiplication})
            ]}),
        ];
        return this.lastTraits;
    }
}

export class Christianity extends Religion {
    constructor(props) {
        super({...props, name: "christianity"});
    }
    getTraits() {
        this.lastTraits = [
            new Trait({name: "render unto caesar", effects: [
                new LegitimacyBonus({amount: 0.05, type: addition})
            ]}),
            new Trait({name: "organised religion", effects: [
                new SpecificBuildingProductivityBonus({amount: 1.25, building: Church.name, type: multiplication})
            ]}),
        ];
        return this.lastTraits;
    }
}

export class RomanPagan extends Religion {
    constructor(props) {
        super({...props, name: "roman pagan"});
    }
    getTraits() {
        this.lastTraits = [
            new Trait({name: "state religion", effects: [
                new LegitimacyBonus({amount: 0.05, type: addition})
            ]}),
            new Trait({name: "elite religion", effects: [
                new HappinessBonus({amount: 0.95, type: multiplication})
            ]}),
        ];
        return this.lastTraits;
    }
}

export class CelticChristianity extends Religion {
    constructor(props) {
        super({...props, name: "celtic christianity"});
    }
    getTraits() {
        this.lastTraits = [
            new Trait({name: "pagan syncretism", effects: [
                new HappinessBonus({amount: 1.03, type: multiplication})
            ]}),
            new Trait({name: "render unto caesar", effects: [
                new LegitimacyBonus({amount: 0.025, type: addition})
            ]}),
        ];
        return this.lastTraits;
    }
}

export class NorsePagan extends Religion {
    constructor(props) {
        super({...props, name: "norse pagan"});
    }
    getTraits() {
        this.lastTraits = [
            new Trait({name: "valhalla", effects: [
                new StrategyBonus({amount: 1.1, type: multiplication})
            ]}),
        ];
        return this.lastTraits;
    }
}

/**
 * Defines which religions are available for each culture, and which is the default.
 * Keys are Culture class constructors; values are { allowed: Religion[], default: Religion }.
 */
export const CULTURE_RELIGION_COMPATIBILITY = {
    Celtic:     { allowed: [CelticPagan, CelticChristianity, Christianity], default: CelticPagan },
    Roman:      { allowed: [RomanPagan, Christianity], default: RomanPagan },
    Byzantine:  { allowed: [Christianity, RomanPagan], default: Christianity },
    Germanic:   { allowed: [GermanPagan, Christianity], default: GermanPagan },
    Viking:     { allowed: [NorsePagan, Christianity], default: NorsePagan },
};

/**
 * Returns the allowed Religion classes for a given culture instance.
 */
export function getAllowedReligions(culture) {
    const key = Object.keys(Cultures).find(k => culture instanceof Cultures[k]);
    if (!key) return [CelticPagan]; // fallback
    return CULTURE_RELIGION_COMPATIBILITY[key]?.allowed || [CelticPagan];
}

/**
 * Returns the default Religion class for a given culture instance.
 */
export function getDefaultReligion(culture) {
    const key = Object.keys(Cultures).find(k => culture instanceof Cultures[k]);
    if (!key) return CelticPagan;
    const ReligionClass = CULTURE_RELIGION_COMPATIBILITY[key]?.default || CelticPagan;
    return new ReligionClass();
}

export function copyReligion(character) {
    if (!character.religion) return new CelticPagan();
    const Religions = { CelticPagan, GermanPagan, Christianity, RomanPagan, CelticChristianity, NorsePagan };
    const ReligionClass = Object.values(Religions).find(r => character.religion instanceof r);
    return ReligionClass ? new ReligionClass() : new CelticPagan();
}

// ── Character/Settlement Name Lists per Culture ────────────────────────────────

export const CULTURE_NAMES = {
    Celtic: {
        characterNames: [
            "Cormac", "Brigid", "Fergus", "Aoife", "Conall", "Niamh", "Eoghan",
            "Deirdre", "Fionn", "Caoimhe", "Ruairi", "Sorcha", "Diarmuid", "Aisling", "Cú Chulainn"
        ],
        settlementNames: [
            "Dún Scaith", "Ráth Mór", "Caer Dyfed", "Dún Aonghasa", "Tír na nÓg",
            "Emain Macha", "Dún Dealgan", "Caer Sidi"
        ]
    },
    Roman: {
        characterNames: [
            "Marcus", "Livia", "Gaius", "Claudia", "Lucius", "Valeria", "Titus",
            "Aurelia", "Quintus", "Flavia", "Publius", "Cornelia", "Decimus", "Julia", "Brutus"
        ],
        settlementNames: [
            "Castra Novum", "Portus Magnus", "Aquila Vicus", "Colonia Firma", "Arx Romana",
            "Vicus Aureus", "Castellum Novum", "Fons Vitae"
        ]
    },
    Byzantine: {
        characterNames: [
            "Konstantinos", "Theodora", "Alexios", "Zoe", "Nikephoros", "Eudokia",
            "Basileios", "Irene", "Ioannes", "Anna", "Romanos", "Helena", "Mikhail", "Sophia", "Leon"
        ],
        settlementNames: [
            "Nikopolis", "Chrysopolis", "Adrianoupolis", "Thessalonike", "Herakleia",
            "Laodikeia", "Philippoupolis", "Anchialos"
        ]
    },
    Germanic: {
        characterNames: [
            "Aldric", "Hildegard", "Wolfram", "Brunhild", "Sigbert", "Adelheid",
            "Hartmann", "Gisela", "Dietrich", "Mechthild", "Konrad", "Irmgard", "Gerhard", "Kunigunde", "Albrecht"
        ],
        settlementNames: [
            "Eisenburg", "Waldheim", "Steinbach", "Grünfels", "Hartenburg",
            "Wolfsberg", "Adlerhorst", "Schwarztal"
        ]
    },
    Viking: {
        characterNames: [
            "Bjorn", "Sigrid", "Leif", "Astrid", "Ragnar", "Freydis", "Gunnar",
            "Ragnhild", "Ivar", "Thyra", "Ulf", "Gudrun", "Halfdan", "Ingrid", "Thorvald"
        ],
        settlementNames: [
            "Ravensfjord", "Ironhaven", "Stormvik", "Skaldheim", "Bjornstad",
            "Ulvhamn", "Grimsborg", "Vindheim"
        ]
    },
};

/**
 * Returns a random character name appropriate for the given culture instance.
 * Falls back to a generic name if the culture is not in CULTURE_NAMES.
 */
export function getRandomCharacterName(culture) {
    const key = Object.keys(Cultures).find(k => culture instanceof Cultures[k]);
    const names = key ? CULTURE_NAMES[key]?.characterNames : null;
    if (!names || names.length === 0) return "Unnamed";
    return chooseRandomly(names);
}

/**
 * Returns a random settlement name appropriate for the given culture instance.
 * Falls back to a generic name if the culture is not in CULTURE_NAMES.
 */
export function getRandomSettlementName(culture) {
    const key = Object.keys(Cultures).find(k => culture instanceof Cultures[k]);
    const names = key ? CULTURE_NAMES[key]?.settlementNames : null;
    if (!names || names.length === 0) return "Settlement";
    return chooseRandomly(names);
}

export class Trait {
    constructor(props) {
        this.name = props.name;
        this.effects = props.effects;
        this.effects.map(effect => effect.setOrigin(this.name));
        if (!this.name) {
            throw Error("name your trait");
        }
    }
    getEffects() {
        if (this.effects) {
            return this.effects;
        } else {
            throw Error("Abtract class extend this funciton or set effects param")
        }
    }
    activate(character) {
        this.pastEffects = this.getEffects();
        this.pastEffects.forEach( bonus => {
            character.activateBonus(bonus);
        });
    }
    deactivate(character) {
        this.pastEffects.forEach( bonus => {
            character.deactivateBonus(bonus);
        });
    }
    getText() {
        let text = [`Trait ${this.name} has following effects:`];
        let effects = this.pastEffects ? this.pastEffects : this.getEffects();
        text = text.concat(effects ? effects.map(bonus => bonus.getEffectText()) : [''])
        return text;
    }
}

const TraitScaler = 0.1;

export class NobleUpbringing extends Trait {
    constructor() {
        super({name: "noble upbringing", effects: [
            new LegitimacyBonus({amount: 1.05, type: multiplication}),
            new DiplomacyBonus({amount: 2*TraitScaler, type: addition}),
            new StrategyBonus({amount: TraitScaler, type: addition}),
            new AdministrationBonus({amount: TraitScaler, type: addition})
        ]})
    }
}

export class MilitaryUpbringing extends Trait {
    constructor() {
        super({name: "military upbringing", effects: [
            new StrategyBonus({amount: 3*TraitScaler, type: addition}),
        ]})
    }
}

export class MerchantUpbringing extends Trait {
    constructor() {
        super({name: "merchant upbringing", effects: [
            new DiplomacyBonus({amount: TraitScaler, type: addition}),
            new AdministrationBonus({amount: 2*TraitScaler, type: addition})
        ]})
    }
}

export class PeasantUpbringing extends Trait {
    constructor() {
        super({name: "peasant upbringing", effects: [
            new LegitimacyBonus({amount: 0.92, type: multiplication}),
            new GeneralProductivityBonus({amount: 1.02, type: multiplication}),
            new DiplomacyBonus({amount: TraitScaler, type: addition}),
            new StrategyBonus({amount: TraitScaler, type: addition}),
            new AdministrationBonus({amount: TraitScaler, type: addition})
        ]})
    }
}

export const ChildhoodTraits = [NobleUpbringing, MilitaryUpbringing, MerchantUpbringing, PeasantUpbringing];

export class SmoothTalker extends Trait {
    constructor() {
        super({name: "smooth talker", effects: [
            new DiplomacyBonus({amount: 2*TraitScaler, type: addition}),
        ]})
    }
}

export class Intelligent extends Trait {
    constructor() {
        super({name: "intelligent", effects: [
            new AdministrationBonus({amount: 2*TraitScaler, type: addition}),
        ]})
    }
}

export class Strategic extends Trait {
    constructor() {
        super({name: "strategic", effects: [
            new StrategyBonus({amount: 2*TraitScaler, type: addition})
        ]})
    }
}

export const AbilityTraits = [SmoothTalker, Intelligent, Strategic];

export class Witty extends Trait {
    constructor() {
        super({name: "witty", effects: [
            new DiplomacyBonus({amount: 2*TraitScaler, type: addition}),
        ]})
    }
}

export class Careful extends Trait {
    constructor() {
        super({name: "careful", effects: [
            new AdministrationBonus({amount: 2*TraitScaler, type: addition}),
        ]})
    }
}

export class Brave extends Trait {
    constructor() {
        super({name: "brave", effects: [
            new StrategyBonus({amount: 2*TraitScaler, type: addition})
        ]})
    }
}

export const PersonalityTraits = [Witty, Careful, Brave];

export class Regalia extends Trait {
    constructor() {
        super({name: "regalia", effects: [
            new DiplomacyBonus({amount: TraitScaler, type: addition}),
        ]})
    }
}

export class Ledger extends Trait {
    constructor() {
        super({name: "ledger", effects: [
            new AdministrationBonus({amount: TraitScaler, type: addition}),
        ]})
    }
}

export class Sword extends Trait {
    constructor() {
        super({name: "sword", effects: [
            new StrategyBonus({amount: TraitScaler, type: addition})
        ]})
    }
}

export const TrinketTraits = [Regalia, Ledger, Sword];

export class JoustingChampion extends Trait {
    constructor() {
        super({name: "jousting champion", effects: [
            new DiplomacyBonus({amount: TraitScaler, type: addition}),
            new StrategyBonus({amount: 2*TraitScaler, type: addition})
        ]})
    }
}

export class Orator extends Trait {
    constructor() {
        super({name: "orator", effects: [
            new DiplomacyBonus({amount: 3*TraitScaler, type: addition}),
        ]})
    }
}

export class Officer extends Trait {
    constructor() {
        super({name: "officer", effects: [
            new StrategyBonus({amount: 2*TraitScaler, type: addition}),
            new AdministrationBonus({amount: TraitScaler, type: addition})
        ]})
    }
}

export class PoliticalVeteran extends Trait {
    constructor() {
        super({name: "political veteran", effects: [
            new DiplomacyBonus({amount: TraitScaler, type: addition}),
            new StrategyBonus({amount: TraitScaler, type: addition}),
            new AdministrationBonus({amount: TraitScaler, type: addition})
        ]})
    }
}

export class SuccessfulMerchant extends Trait {
    constructor() {
        super({name: "successful merchant", effects: [
            new DiplomacyBonus({amount: TraitScaler, type: addition}),
            new AdministrationBonus({amount: 2*TraitScaler, type: addition})
        ]})
    }
}

export const FameTraits = [JoustingChampion, Orator, Officer, PoliticalVeteran, SuccessfulMerchant];

export class Character {
    constructor(props) {
        this.name = props.name || "Unnamed Character";
        // Flag: true if the character name has never been manually changed by the player.
        // Used by changeCulture() to auto-rename when culture changes.
        this._nameIsDefault = true;
        this.isPlayer = props.isPlayer || false;
        this.gameClock = props.gameClock;
        this.traitGroups = {
            childhoodTrait: {trait: props.childhoodTrait, choices:ChildhoodTraits, name: "childhood trait"},
            abilityTrait: {trait: props.abilityTrait, choices:AbilityTraits, name: "ability trait"},
            personalityTrait: {trait: props.personalityTrait, choices:PersonalityTraits, name: "personality trait"},
            fameTrait: {trait: props.fameTrait, choices:FameTraits, name: "fame trait"},
            trinketTrait: {trait: props.trinketTrait, choices:TrinketTraits, name: "trinket trait"}
        }
        // Force-stop the timer on day 1 for the player until all traits are chosen.
        // This is released in checkTraitsComplete() once all 5 trait groups are filled.
        this._traitsForceStopReason = "Player must choose all character traits before the game begins";
        if (this.isPlayer && this.gameClock) {
            this.gameClock.forceStopTimer(this._traitsForceStopReason);
        }
        this.legitimacy = new Variable({name:`legitimacy`, startingValue:0.1});
        this.diplomacy = new Variable({name:`diplomacy`, startingValue:props.diplomacy});
        this.strategy = new Variable({name:`strategy`, startingValue:props.strategy});
        this.administration = new Variable({name:`administration`, startingValue:props.administration});
        this.administrativeEfficiency = new Variable({name:`administration efficiency`, startingValue:0.9, modifiers:[
            new VariableModifier({type:addition, variable: new Variable({name:"effect of administration", startingValue:0, modifiers: [
                new VariableModifier({variable: this.administration, type: addition}),
                new VariableModifier({startingValue:0.3, type: multiplication})
            ]})})
        ]});
        this.activeBonuses = new ActiveBonuses(this);
        this.traits = [];
        this.settlements = [];
        this.characterEffects = [
            new GeneralProductivityBonus({name: "Leader administration", amount: this.administrativeEfficiency, type:multiplication})
        ];
        this.faction = null; // Set by setFaction() below, once the traits can change
        this.changeCulture(props.culture);
        // Religion: use provided religion, or derive default from culture
        const initialReligion = props.religion || getDefaultReligion(this.culture);
        this.changeReligion(initialReligion);
        this.setFaction(props.faction || new Faction({leader: this, name: props.factionName, gameClock: this.gameClock}));
        if (!this.culture) {
            throw Error("everyone needs a culture")
        }
        if (props.randomizeTraits) {
            this.randomizeTraits();
        }
    }
    /**
     * Check whether all 5 trait groups are filled. If so, and the player timer
     * force-stop is still active, release it. Called after every addTrait/removeTrait.
     */
    checkTraitsComplete() {
        if (!this.isPlayer || !this.gameClock || !this._traitsForceStopReason) return;
        const allFilled = Object.values(this.traitGroups).every(tg => tg.trait !== null && tg.trait !== undefined);
        if (allFilled) {
            // Only unforce-stop if we are currently holding the stop
            if (this.gameClock.forceStops.includes(this._traitsForceStopReason)) {
                this.gameClock.unforceStopTimer(this._traitsForceStopReason);
            }
        } else {
            // Re-apply the stop if a trait was removed and not all groups are filled
            if (!this.gameClock.forceStops.includes(this._traitsForceStopReason)) {
                this.gameClock.forceStopTimer(this._traitsForceStopReason);
            }
        }
    }
    randomizeTraits() {
        Object.keys(this.traitGroups).forEach(traitGroup => {
            const trait = chooseRandomly(this.traitGroups[traitGroup].choices);
            this.addTrait(new trait());
        });
    }
    /** Leaves the old faction, with the settlements, and takes the traits of the new one instead */
    setFaction(faction) {
        if (faction === this.faction) {
            return;
        }
        this.faction?.leaveFaction(this);
        this.faction = faction;
        this.faction.joinFaction(this);
        this.settlements.forEach(settlement => settlement.followFaction());
        this.updateFactionTraits(); // Also removes those of the old faction
    }
    updateFactionTraits() {
        if (this.factionTraits) {
            this.factionTraits.forEach(trait => this.removeTrait(trait));
        }
        this.factionTraits = this.faction.getTraits(); // intentional that we generate new traits each time
        this.factionTraits.forEach(trait => this.addTrait(trait));
    }
    addSettlement(settlement) {
        this.settlements.push(settlement);
        this.faction.settlementsChanged();
        this.faction.learnResearchOf(settlement);
        this.faction.settlements.forEach(member => this.faction.shareResearch(member));
        this.traits.forEach(trait => {
            let effects = trait.pastEffects ? trait.pastEffects : trait.getEffects()
            effects.forEach(effect => {
                if (effect instanceof SettlementBonus) {
                    settlement.activateBonus(effect);
                }
            });
        });
        this.characterEffects.forEach(effect => {
            if (effect instanceof SettlementBonus) {
                settlement.activateBonus(effect);
            }
        });
    }
    removeSettlement(settlement) {
        const index = this.settlements.indexOf(settlement);
        if (index > -1) { // only splice array when item is found
            this.settlements.splice(index, 1); // 2nd parameter means remove one item only
        }
        this.faction.settlementsChanged();
        this.traits.forEach(trait => {
            let effects = trait.pastEffects ? trait.pastEffects : trait.getEffects()
            effects.forEach(effect => {
                if (effect instanceof SettlementBonus) {
                    settlement.deactivateBonus(effect);
                }
            });
        });
        this.characterEffects.forEach(effect => {
            if (effect instanceof SettlementBonus) {
                settlement.deactivateBonus(effect);
            }
        });
    }
    changeCulture(culture) {
        // Track whether this is a culture change (vs. initial assignment at construction).
        // On initial construction, this.culture is undefined, so this is the first call.
        const isCultureChange = !!this.culture;

        if (this.culture) {
            // Use lastTraits if available (set by getTraits()).
            // If lastTraits is undefined the culture was never activated (e.g. directly assigned
            // without going through changeCulture), so there is nothing to remove.
            if (this.culture.lastTraits) {
                this.culture.lastTraits.forEach(lastTrait => this.removeTrait(lastTrait));
            }
        }
        this.culture = culture;
        this.culture.getTraits().forEach(lastTrait => this.addTrait(lastTrait));
        // When culture changes, reset religion to the new culture's default
        // (only if religion is already set and is no longer compatible)
        if (this.religion) {
            const allowed = getAllowedReligions(this.culture);
            const stillCompatible = allowed.some(R => this.religion instanceof R);
            if (!stillCompatible) {
                this.changeReligion(getDefaultReligion(this.culture));
            }
        }
        // Auto-rename character and settlements if their names are still the default.
        // Only fires on actual culture changes (not on initial construction).
        if (isCultureChange) {
            if (this._nameIsDefault) {
                this.name = getRandomCharacterName(this.culture);
                // Keep _nameIsDefault = true so further culture changes keep renaming.
                // The flag is only cleared when the player manually edits the name.
            }
            this.settlements.forEach(settlement => {
                if (settlement._nameIsDefault) {
                    settlement.name = getRandomSettlementName(this.culture);
                    // Keep _nameIsDefault = true so further culture changes keep renaming.
                }
            });
        }
    }
    changeReligion(religion) {
        if (this.religion) {
            // Use lastTraits if available (set by getTraits()).
            // If lastTraits is undefined the religion was never activated, so nothing to remove.
            if (this.religion.lastTraits) {
                this.religion.lastTraits.forEach(lastTrait => this.removeTrait(lastTrait));
            }
        }
        this.religion = religion;
        this.religion.getTraits().forEach(lastTrait => this.addTrait(lastTrait));
    }
    addTrait(trait) {
        Logger.debug(`Trait added: ${trait.name} to ${this.name}`, { character: this.name, trait: trait.name, isPlayer: this.isPlayer });
        trait.activate(this);
        this.traits.push(trait);
        Object.entries(this.traitGroups).forEach(([key, traitGroup]) => {
            if (traitGroup.choices.some(chTrait => trait instanceof chTrait)) {
                if (traitGroup.trait) {
                    throw Error("setting trait twice");
                }
                traitGroup.trait = trait;
            }
        });
        this.checkTraitsComplete();
    }
    removeTrait(trait) {
        Logger.debug(`Trait removed: ${trait.name} from ${this.name}`, { character: this.name, trait: trait.name, isPlayer: this.isPlayer });
        trait.deactivate(this);
        const index = this.traits.indexOf(trait);
        if (index > -1) { // only splice array when item is found
            this.traits.splice(index, 1); // 2nd parameter means remove one item only
        }
        Object.entries(this.traitGroups).forEach(([key, traitGroup]) => {
            if (traitGroup.choices.some(chTrait => trait instanceof chTrait)) {
                traitGroup.trait = null;
            }
        });
        this.checkTraitsComplete();
    }
    activateBonus(bonus) {
        if (bonus instanceof CharacterBonus) {
            this.activeBonuses.activate(bonus);
        } else if (bonus instanceof SettlementBonus) {
            this.settlements.forEach(settlement => settlement.activateBonus(bonus));
        } else {
            throw Error("didn't recognise bonus")
        }
    }
    deactivateBonus(bonus) {
        if (bonus instanceof CharacterBonus) {
            this.activeBonuses.deactivate(bonus);
        } else if (bonus instanceof SettlementBonus) {
            this.settlements.forEach(settlement => settlement.deactivateBonus(bonus));
        } else {
            throw Error("didn't recognise bonus")
        }  
    }
}

/**
 * Preset leader builds for fast playtesting.
 * Each preset specifies one trait class per trait group (in order:
 * childhoodTrait, abilityTrait, personalityTrait, fameTrait, trinketTrait).
 */
export const LEADER_PRESETS = [
    {
        name: "The Druid",
        description: "Wise-man. Strong administration and diplomacy, modest productivity bonus from peasant roots. Slightly reduced legitimacy.",
        traits: [PeasantUpbringing, Intelligent, Careful, PoliticalVeteran, Ledger]
    },
    {
        name: "The Centurion",
        description: "Military commander. Dominant strategy, some administrative discipline. Suited for defence and raids.",
        traits: [MilitaryUpbringing, Strategic, Brave, Officer, Sword]
    },
    {
        name: "The Merchant Prince",
        description: "Trade-focused noble. High diplomacy and administration. Excels at market income and trade deals.",
        traits: [MerchantUpbringing, SmoothTalker, Witty, SuccessfulMerchant, Regalia]
    },
    {
        name: "The Chieftain",
        description: "Noble warrior-diplomat. Balanced strategy and diplomacy with legitimacy bonus. Good all-rounder for early game.",
        traits: [NobleUpbringing, Strategic, Witty, JoustingChampion, Regalia]
    },
    {
        name: "The Scholar",
        description: "Bookish administrator. Highest administration of any preset. Maximises settlement productivity and efficiency.",
        traits: [MerchantUpbringing, Intelligent, Careful, PoliticalVeteran, Ledger]
    },
];

// Notes
// - Link events in with character stats. Make events have temporary effects to support, or more rarely, to legitimacy
