import { Logger } from "../logger";
import { rollSuccess, successToNumber, successToTruthy, majorSuccessText, successText, failureText } from "../rolling";
import { daysInYear, winter } from "../seasons";
import { ChangePopulationBonus, ChangePriceBonus, GeneralProductivityBonus, HealthBonus, SimpleSettlementModifier, SpecificBuildingChangeSizeBonus, SpecificBuildingProductivityBonus, TemporaryGeneralProductivityBonus, TemporaryHappinessBonus, TemporaryLocalLegitimacyBonus } from "../settlement/bonus";
import { Farm, HuntingCabin, IronMine } from "../settlement/building";
import { Resources } from "../settlement/resource";
import { Variable, VariableModifier, addition, multiplication, subtraction } from "../UIUtils";
import { roundNumber } from "../utils";
import { ChangeEventDuration, EventChoice, ProbabilisticEventChoice, RegularSettlementEvent, SettlementEvent, TemporaryEventDisabled } from "./event";

/** A part of the building's size, rounded up: at least 1, but never more than there is. */
function partOfBuildingSize(building, proportion) {
    const size = building.size.currentValue;
    return Math.min(size, Math.max(1, Math.round(0.5 + size * proportion)));
}

export class CropBlight extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "crop blight",
            checkEveryAvg: daysInYear,
            variance: 0.45, 
            eventDuration:  daysInYear / 2,
            forcePause: true,
            ...props
        });
    }
    eventShouldFire_() {
        return successToTruthy(rollSuccess(0.2));
    }
    getEventChoices() {
        if (this.settlements.length !== 1) {
            throw Error("this is a single-settlement event")
        }
        if (this.choiceApplied) {
            return [];
        }
        let amount = -1 * partOfBuildingSize(this.settlements[0].getBuildingByName(Farm.name), 0.2);
        return [
            new EventChoice({name: "Wait it out", effects: []}),
            new EventChoice({name: "Destroy some fields to limit the damage", effects: [
                new SpecificBuildingChangeSizeBonus({building: Farm.name, amount}),
                new ChangeEventDuration({amount: 0.5})
            ]})
        ]
    }
    getBonuses() {
        this.cropBlightModifier = 0.9 - 0.2*Math.random();
        Logger.info(`Crop blight: farm productivity modifier ${this.cropBlightModifier.toFixed(3)}`, { day: this.timer.currentValue });
        return [new SpecificBuildingProductivityBonus({name: "effect of crop blight", building: Farm.name, amount: this.cropBlightModifier})];
    }
}

export class LocalMiracle extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "local miracle",
            checkEveryAvg: daysInYear*4,
            variance: 0.25, 
            eventDuration:  roundNumber(daysInYear*1.5, 0),
            ...props
        });
    }
    eventShouldFire_() {
        return successToTruthy(rollSuccess(0.25));
    }
    getEventChoices() {
        return [];
    }
    getBonuses() {
        let happinessModifier = 0.2;
        return [new TemporaryHappinessBonus({
            name: "effect of local miracle", 
            amount: happinessModifier,
            duration: this.eventDuration.currentValue,
            timer: this.timer
        })];
    }
}

export class MineShaftCollapse extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "iron mine shaft collapse",
            checkEveryAvg: daysInYear*2,
            variance: 0.5, 
            eventDuration: 1,
            forcePause: true,
            ...props
        });
    }
    eventShouldFire_() {
        if (this.settlements.length !== 1) {
            throw Error("this is a single-settlement event")
        }
        let mine = this.settlements[0].getBuildingByName(IronMine.name);
        if (!mine || mine.size.currentValue === 0) {
            return false;
        }

        return successToTruthy(rollSuccess(0.2));
    }
    getEventChoices() {
        if (this.settlements.length !== 1) {
            throw Error("this is a single-settlement event")
        }
        if (this.choiceApplied) {
            return [];
        }
        let amount = -1 * partOfBuildingSize(this.settlements[0].getBuildingByName(IronMine.name), 0.3);
        return [
            new EventChoice({name: "Destroy the dangerous shafts", effects: [
                new SpecificBuildingChangeSizeBonus({building: IronMine.name, amount}),
            ]}),
            new EventChoice({name: "Do nothing", effects: [
                new TemporaryHappinessBonus({
                    name: "dissapointed at response to mine collapse", 
                    amount: -0.05,
                    duration: roundNumber(daysInYear*1.5, 0),
                    timer: this.timer
                })
            ]})
        ];
    }
    getBonuses() {
        const numWorkers = this.settlements[0].getBuildingByName(IronMine.name).filledJobs.currentValue;
        if (numWorkers === 0) {
            return []; // Nobody was in there
        }
        let numDied = Math.round(Math.min(5, Math.max(1, numWorkers*0.15)));
        return [new ChangePopulationBonus({
            name: "death from mine collapse", 
            amount: -numDied
        }), new TemporaryHappinessBonus({
            name: "grieving death from mine collapse", 
            amount: -0.03,
            duration: roundNumber(daysInYear, 0),
            timer: this.timer
        })];
    }
}

export class Fire extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "fire!",
            checkEveryAvg: daysInYear*3,
            variance: 0.45, 
            eventDuration: 1,
            pause: true,
            ...props
        });
    }
    eventShouldFire_() {
        return successToTruthy(rollSuccess(0.25));
    }
    getEventChoices() {
        return [];
    }
    getBonuses() {
        let bonuses = [];
        let success = rollSuccess(0.15);
        let buildings = this.settlements[0].getBuildings().filter(building => building.size.currentValue > 0 && building.flammable);
        if (buildings.length === 0) {
            console.log("WARN: couldn't find a building to burn, this is weird");
            return [];
        }
        let building = buildings[Math.floor(Math.random()*buildings.length)];
        let successNumber = successToNumber(success, 1);
        let buildingSizeChange = -1*Math.round(Math.max(1, Math.min(building.size.currentValue, (0.3-0.2*successNumber)*building.size.currentValue)));
        bonuses.push(new SpecificBuildingChangeSizeBonus({building: building.name, amount: buildingSizeChange}));
        if (!successToTruthy(success)) {
            let numDead = Math.round(Math.max(1, Math.min(10, building.size.currentValue*(0.5-successNumber)))); // successNumber negative here
            bonuses.push(new ChangePopulationBonus({
                name: "death from fire", 
                amount: -numDead
            }), new TemporaryHappinessBonus({
                name: "grieving death from fire", 
                amount: 0.04*successNumber, // successNumber negative here
                duration: roundNumber(daysInYear*1.5, 0),
                timer: this.timer
            }));
        }
        return bonuses;
    }
}

export class Pestilence extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "pestilence",
            checkEveryAvg: daysInYear*4,
            variance: 0.35,
            eventDuration: daysInYear*0.65,
            forcePause: true,
            ...props
        });
        this.severity = 1;
    }
    eventShouldFire_() {
        return successToTruthy(rollSuccess(0.25));
    }
    getEventChoices() {
        return [
            new EventChoice({name: "Do nothing", effects: [
                new HealthBonus({
                    name: "pestilence spreading",
                    amount: 0.7,
                })
            ]}),
            new EventChoice({name: "Quarantine the sick", effects: [
                new GeneralProductivityBonus({
                    name: "the sick are quarantined",
                    amount: 0.9
                }),
                new HealthBonus({
                    name: "pestilence slightly spreading",
                    amount: 0.85,
                }),
                new ChangeEventDuration({
                   amount: 0.85
                })
            ]}),
            new EventChoice({name: "Quarantine the sick and their families", effects: [
                new GeneralProductivityBonus({
                    name: "the sick & their family quarantined",
                    amount: 0.7
                }),
                new ChangeEventDuration({
                    amount: 0.5
                })
            ]})
        ];
    }
    getBonuses() {
        // Roll severity 1-3 (hidden from player — they just see the effects)
        this.severity = Math.ceil(Math.random() * 3); // 1=mild, 2=moderate, 3=severe
        const severityName = ["mild", "moderate", "severe"][this.severity - 1];

        // --- Severity scale: how much this severity amplifies the base damage ---
        // Stored as a Variable so the UI can show it as a named modifier.
        this.severityScale = new Variable({
            name: "pestilence severity scale",
            startingValue: [0.6, 1.0, 1.6][this.severity - 1],
            displayRound: 2,
        });

        // --- Severity floor: minimum damage regardless of roll ---
        // Ensures a lucky roll is still meaningfully worse at higher severity.
        this.severityFloor = new Variable({
            name: "pestilence severity floor",
            startingValue: 0.18 * this.severity,  // 0.18 / 0.36 / 0.54
            displayRound: 2,
        });

        // --- Roll outcome ---
        const success = rollSuccess(0.5);
        const successNumber = successToNumber(success, 2); // -3, -1, 1, 3

        // --- Raw health damage: base formula × severity scale ---
        // base = 3 × 0.07 × (2 − 0.7 × successNumber)
        // Multiplied by severityScale via a Variable modifier so the breakdown is transparent.
        this.rawHealthDamage = new Variable({
            name: "pestilence raw health damage",
            startingValue: 3 * 0.07 * (2 - 0.7 * successNumber),
            displayRound: 3,
            modifiers: [
                new VariableModifier({variable: this.severityScale, type: multiplication}),
            ],
        });

        // --- Final health damage: clamped to [severityFloor, 1.0] ---
        // Cap at 1.0: damage > 1.0 makes the health modifier (1 − damage) negative, which is nonsensical.
        // Floor ensures major successes are still punishing at higher severity.
        this.healthDamage = new Variable({
            name: "pestilence health damage",
            startingValue: 0,
            displayRound: 3,
            min: this.severityFloor,
            max: new Variable({name: "max health damage", startingValue: 1.0}),
            modifiers: [
                new VariableModifier({variable: this.rawHealthDamage, type: addition}),
            ],
        });

        // --- Health modifier: 1 − damage, applied as a multiplication modifier on health ---
        this.healthModifier = new Variable({
            name: "pestilence health modifier",
            startingValue: 1,
            displayRound: 3,
            modifiers: [
                new VariableModifier({variable: this.healthDamage, type: subtraction}),
            ],
        });

        // --- Duration scales with severity: [0.417, 0.5, 0.583] years → [5, 6, 7] ticks ---
        const durationScale = [0.417, 0.5, 0.583][this.severity - 1];
        this.eventDuration.setNewBaseValue(
            Math.round(daysInYear * durationScale),
            'pestilence severity'
        );

        // --- Flavour text: severity name, damage, and duration ---
        const severityDescriptions = [
            "A mild illness is spreading through the settlement.",
            "A serious pestilence has broken out.",
            "A devastating plague has struck the settlement.",
        ];
        this.bonusFlavourText = [
            severityDescriptions[this.severity - 1],
            `Severity: ${severityName} (${this.severity}/3) — health reduced to ${Math.round(this.healthModifier.currentValue * 100)}% for ${this.eventDuration.currentValue} days.`,
        ].join(" ");

        Logger.info(
            `Pestilence: severity ${this.severity} (${severityName}), raw damage ${this.rawHealthDamage.currentValue.toFixed(3)}, clamped damage ${this.healthDamage.currentValue.toFixed(3)}, health modifier ${this.healthModifier.currentValue.toFixed(3)}, duration ${this.eventDuration.currentValue} days`,
            { day: this.timer.currentValue, severity: this.severity, healthDamage: this.healthDamage.currentValue }
        );

        return [new HealthBonus({
            name: "pestilence",
            amount: this.healthModifier,  // Variable — SimpleSettlementModifier.apply() handles Variable amounts
        })];
    }
}

export class WolfAttack extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "wolf attack",
            checkEveryAvg: daysInYear*3,
            variance: 0.35, 
            eventDuration: 1,
            forcePause: true,
            ...props
        });
    }
    eventShouldFire_() {
        return successToTruthy(rollSuccess(0.25));
    }
    getEventChoices() {
        return [
            new EventChoice({name: "Do nothing", effects: [
                new TemporaryHappinessBonus({
                    name: "did nothing about wolf attack", 
                    amount: -0.05,// this number is negative
                    duration: roundNumber(daysInYear, 0),
                    timer: this.timer
                })
            ]}),
            new ProbabilisticEventChoice({name: "Hunt the wolves down", effects: [],
                successChance: new Variable({startingValue: 0.2, modifiers:[
                    new VariableModifier({variable: this.settlements[0].leader.strategy, type: addition})
                ]}), successEffects: [
                    // Need to fill this out
                    new TemporaryEventDisabled({
                        amount: 4*this.checkEveryAvg
                    })
                ], majorFailureEffects: [
                    new ChangePopulationBonus({
                        name: "death from wolf hunting down wolves", 
                        amount: -1
                    })
                ]
            })
        ];
    }
    getBonuses() {
        let bonuses = [];
        let success = rollSuccess(0.4);
        let successNumber = successToNumber(success, 2); // can be -3,-1,1,3
        this.bonusFlavourText = "Some wolves attacked and "
        if (success !== majorSuccessText) {
            let population = this.settlements[0].populationSizeExternal.currentValue;
            let numDead = -Math.round(Math.min(7, Math.max(1, (2 - successNumber)*population/50.0)))
            bonuses.push(new ChangePopulationBonus({
                name: "death from wolf attack", 
                amount: numDead
            }));
            bonuses.push(new TemporaryHappinessBonus({
                name: "grieving death from wolf attack", 
                amount: 1 + 0.05*(-2 + successNumber),// between 0.95 and 0.75, mulitplicative
                duration: roundNumber(daysInYear, 0),
                type: multiplication,
                timer: this.timer
            }));
            this.bonusFlavourText += "they killed some villagers";
        } else {
            this.bonusFlavourText += "we got lucky, no one was hurt";
        }

        return bonuses;
    }
}

export class CourtIntrigue extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "court intrigue",
            checkEveryAvg: daysInYear*3.5,
            variance: 0.35, 
            eventDuration: 1,
            forcePause: true,
            ...props
        });
    }
    eventShouldFire_() {
        return successToTruthy(rollSuccess(0.35));
    }
    getEventChoices() {
        return [
            new EventChoice({name: "Do nothing", effects: [
                new TemporaryGeneralProductivityBonus({
                    name: "nobles acquired more power during court intrigue", timer: this.timer,
                    amount: 0.98, duration: daysInYear*20, type:multiplication
                })
            ]}),
            new ProbabilisticEventChoice({name: "Negotiate with them", effects: [],
                successChance: new Variable({startingValue: 0.15, modifiers:[
                    new VariableModifier({variable: this.settlements[0].leader.diplomacy, type: addition})
                ]}), 
                majorSuccessEffects: [
                    new TemporaryLocalLegitimacyBonus({
                        name: "consolidated power during court intrigue", timer: this.timer,
                        amount: 0.1, duration:daysInYear*15
                    })
                ],
                successEffects: [
                    new TemporaryEventDisabled({
                        amount: 2*this.checkEveryAvg
                    }),
                    new TemporaryLocalLegitimacyBonus({
                        name: "negotiated with nobles during court intrigue", timer: this.timer,
                        amount: 0.05, duration:daysInYear*15
                    })
                ], majorFailureEffects: [
                    new TemporaryLocalLegitimacyBonus({
                        name: "nobles acquire a lot more power during court intrigue", timer: this.timer,
                        amount: -0.05, duration:daysInYear*15
                    }),
                    new TemporaryGeneralProductivityBonus({
                        name: "nobles acquire a lot more power during court intrigue", timer: this.timer,
                        amount: 0.96, duration: daysInYear*10, type:multiplication
                    })
                ]
            }),
            new ProbabilisticEventChoice({name: "Use the law to outmaneouver them", effects: [],
                successChance: new Variable({startingValue: -0.1, modifiers:[
                    new VariableModifier({variable: this.settlements[0].leader.administration, type: addition})
                ]}), 
                majorSuccessEffects: [
                    new TemporaryEventDisabled({
                        amount: 5*this.checkEveryAvg
                    }),
                    new TemporaryLocalLegitimacyBonus({
                        name: "majorly outmaneouvered the nobles during court intrigue", timer: this.timer,
                        amount: 0.1, duration:daysInYear*15
                    })
                ],
                successEffects: [
                    new TemporaryEventDisabled({
                        amount: 3*this.checkEveryAvg
                    }),
                    new TemporaryLocalLegitimacyBonus({
                        name: "outmaneouvered the nobles during court intrigue", timer: this.timer,
                        amount: 0.05, duration:daysInYear*15
                    })
                ], majorFailureEffects: [
                    new TemporaryLocalLegitimacyBonus({
                        name: "outmaneouvered by the nobles during court intrigue", timer: this.timer,
                        amount: -0.02, duration:daysInYear*15
                    })
                ]
            })
        ];
    }
    getBonuses() {
        let bonuses = [];
        this.bonusFlavourText = "Some nobles are plotting to acquire more power"
        bonuses.push(
            new TemporaryLocalLegitimacyBonus({
                name: "plotting nobles", timer: this.timer,
                amount: 0.95, duration:daysInYear*5, type:multiplication
            })
        );
        return bonuses;
    }
}

export class HarvestEvent extends SettlementEvent {
    constructor(props) {
        super({
            name: "harvest event",
            checkEvery: daysInYear,
            singleSettlement: false,
            ...props
        });
        // this.triggerChecks(); // Harvest fires immediately
        this.lastChecked = -this.checkEvery; // Harvest fires on day one of the year
        // If true, the next getBonuses() call will produce a "success" (decent, not amazing) harvest.
        // Set by _applyScenario when goodFirstYearHarvest is enabled.
        this.forceGoodNextHarvest = props.forceGoodNextHarvest || false;
        // Optional callback to show a game message pop-up when the harvest fires.
        this.addGameMessage = props.addGameMessage || null;
        // HarvestEvent is a GLOBAL event (stored in game.globalEvents, not settlement.settlementEvents).
        // The eventBanUntilDay scenario field only iterates settlement.settlementEvents, so the harvest
        // is already excluded from the event ban by architecture. This flag documents that intent and
        // can be checked defensively if the ban logic is ever refactored.
        this.excludeFromEventBan = true;
    }
    eventShouldFire_(day, settlements) {
        return true;
    }
    getBonuses() {
        if (this.forceGoodNextHarvest) {
            // Force a "success" outcome — decent but not amazing (modifier = 1.0)
            // successToNumber('success', 3) = 1, so 0.95 + 0.05*1 = 1.0
            this.forceGoodNextHarvest = false; // Only applies once
            this.harvestSuccess = successText;
            this.harvestModifier = 1.0;
        } else {
            this.harvestSuccess = rollSuccess(0.7);
            let harvestSuccess  = successToNumber(this.harvestSuccess, 3);
            this.harvestModifier = 0.95 + 0.05*harvestSuccess; // varies between ~0.75 and ~1.15
        }
        Logger.info(`Harvest result: ${this.harvestSuccess}`, { modifier: this.harvestModifier, day: this.timer.currentValue });
        // Show a pop-up message to the player with the harvest result
        if (this.addGameMessage) {
            const qualityText = this.harvestSuccess === majorSuccessText ? 'Excellent' :
                                this.harvestSuccess === successText ? 'Good' :
                                this.harvestSuccess === failureText ? 'Poor' : 'Very Poor';
            const modifierPct = Math.round((this.harvestModifier - 1) * 100);
            const sign = modifierPct >= 0 ? '+' : '';
            this.addGameMessage(`🌾 Harvest: ${qualityText} (farm productivity ${sign}${modifierPct}%)`);
        }
        return [
            new SpecificBuildingProductivityBonus({name: "effect of weather on the harvest", building: Farm.name, amount: this.harvestModifier}),
            new ChangePriceBonus({name: "effect of weather on the harvest", resource: Resources.food, amount: 1/this.harvestModifier})
        ];
    }
}

// ─── §3.3 New Events ──────────────────────────────────────────────────────────

export class WarmSpell extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "warm spell",
            checkEveryAvg: daysInYear * 2,
            variance: 0.4,
            eventDuration: Math.round(daysInYear / 2),
            ...props
        });
        this._coalModifier = null;
    }
    eventShouldFire_() { return successToTruthy(rollSuccess(0.3)); }
    getEventChoices() { return []; }
    getBonuses() {
        return [
            new TemporaryHappinessBonus({
                name: "warm spell happiness",
                amount: 0.08,
                duration: this.eventDuration.currentValue,
                timer: this.timer
            })
        ];
    }
    getText() {
        const base = super.getText ? super.getText() : [`Event ${this.name} will last for ${this.eventDuration ? this.eventDuration.currentValue : 0} days and has following effects:`];
        // The coal reduction is applied directly (not via a SettlementBonus), so we add it manually
        return [...base, 'Coal demand reduced by 30% (×0.7) for the duration.'];
    }
    fire_() {
        const bonuses = this.getBonuses();
        bonuses.forEach(bonus => {
            bonus.setOrigin("Event:" + this.name);
            this.settlements.forEach(s => s.activateBonus(bonus));
        });
        this.lastBonuses = bonuses;
        this.choiceApplied = false;
        this.appliedChoice = null;
        // Reduce coal demand by 30% (×0.7 multiplier)
        this._coalModifier = new VariableModifier({
            name: "warm spell coal reduction",
            startingValue: 0.7,
            type: multiplication
        });
        this.settlements.forEach(s => {
            if (s.popDemands && s.popDemands.coal) {
                s.popDemands.coal.idealAmount.addModifier(this._coalModifier);
            }
        });
    }
    end_() {
        this.deactivateBonusesAndEventEffects();
        if (this._coalModifier) {
            this.settlements.forEach(s => {
                if (s.popDemands && s.popDemands.coal) {
                    try { s.popDemands.coal.idealAmount.removeModifier(this._coalModifier); } catch(e) {}
                }
            });
            this._coalModifier = null;
        }
        this.lastBonuses = null;
        this.choiceApplied = false;
        this.appliedChoice = null;
    }
}

export class MerchantBoom extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "merchant boom",
            checkEveryAvg: daysInYear * 3,
            variance: 0.35,
            eventDuration: Math.round(daysInYear / 3),
            ...props
        });
    }
    eventShouldFire_() { return successToTruthy(rollSuccess(0.25)); }
    getEventChoices() { return []; }
    getBonuses() {
        return [new SimpleSettlementModifier({
            name: "merchant boom trade factor",
            variableAccessor: "tradeFactor",
            amount: 0.3,
            type: addition
        })];
    }
}

export class HuntingGameSurplus extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "hunting game surplus",
            checkEveryAvg: daysInYear * 2,
            variance: 0.4,
            eventDuration: Math.round(daysInYear / 2),
            ...props
        });
    }
    eventShouldFire_() { return successToTruthy(rollSuccess(0.3)); }
    getEventChoices() { return []; }
    getBonuses() {
        return [new SpecificBuildingProductivityBonus({
            name: "hunting game surplus",
            building: HuntingCabin.name,
            amount: 1.3
        })];
    }
}

export class DryHuntingLands extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "dry hunting lands",
            checkEveryAvg: daysInYear * 2.5,
            variance: 0.4,
            eventDuration: Math.round(daysInYear * 0.65),
            ...props
        });
    }
    eventShouldFire_() { return successToTruthy(rollSuccess(0.25)); }
    getEventChoices() { return []; }
    getBonuses() {
        return [new SpecificBuildingProductivityBonus({
            name: "dry hunting lands",
            building: HuntingCabin.name,
            amount: 0.5
        })];
    }
}

export class Blizzard extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "blizzard",
            checkEveryAvg: daysInYear,
            variance: 0.3,
            eventDuration: 3,
            ...props
        });
        this._coalModifier = null;
        this._tradeModifier = null;
    }
    eventShouldFire_() {
        // Only fires in winter
        if (this.timer.translatedTime.season !== winter) return false;
        return successToTruthy(rollSuccess(0.2));
    }
    getEventChoices() { return []; }
    getBonuses() {
        return [
            new SpecificBuildingProductivityBonus({
                name: "blizzard farm penalty",
                building: Farm.name,
                amount: 0.75
            }),
            new GeneralProductivityBonus({
                name: "blizzard productivity penalty",
                amount: 0.85
            })
        ];
    }
    fire_() {
        const bonuses = this.getBonuses();
        bonuses.forEach(bonus => {
            bonus.setOrigin("Event:" + this.name);
            this.settlements.forEach(s => s.activateBonus(bonus));
        });
        this.lastBonuses = bonuses;
        this.choiceApplied = false;
        this.appliedChoice = null;
        this._coalModifier = new VariableModifier({
            name: "blizzard coal demand",
            startingValue: 1.0,
            type: addition
        });
        this._tradeModifier = new VariableModifier({
            name: "blizzard trade penalty",
            startingValue: -0.5,
            type: addition
        });
        this.settlements.forEach(s => {
            if (s.popDemands && s.popDemands.coal) {
                s.popDemands.coal.idealAmount.addModifier(this._coalModifier);
            }
            s.tradeFactor.addModifier(this._tradeModifier);
        });
    }
    end_() {
        this.deactivateBonusesAndEventEffects();
        this.settlements.forEach(s => {
            if (this._coalModifier && s.popDemands && s.popDemands.coal) {
                try { s.popDemands.coal.idealAmount.removeModifier(this._coalModifier); } catch(e) {}
            }
            if (this._tradeModifier) {
                try { s.tradeFactor.removeModifier(this._tradeModifier); } catch(e) {}
            }
        });
        this._coalModifier = null;
        this._tradeModifier = null;
        this.lastBonuses = null;
        this.choiceApplied = false;
        this.appliedChoice = null;
    }
}

export class RatsInStorage extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "rats in storage",
            checkEveryAvg: daysInYear * 2,
            variance: 0.5,
            eventDuration: 1,
            forcePause: true,
            ...props
        });
        this._foodLost = 0;
    }
    eventShouldFire_() { return successToTruthy(rollSuccess(0.2)); }
    getEventChoices() {
        return [
            new EventChoice({name: "Acknowledge", effects: []})
        ];
    }
    getBonuses() { return []; }
    fire_() {
        const settlement = this.settlements[0];
        const foodStorage = settlement.resourceStorages.find(rs => rs.resource.name === 'food');
        const currentFood = foodStorage ? foodStorage.amount.baseValue : 0;
        this._foodLost = Math.round(currentFood * (0.1 + 0.1 * Math.random())); // 10–20%
        this.bonusFlavourText = `Rats got into the food stores and ate ${this._foodLost} units of food.`;
        if (foodStorage && this._foodLost > 0) {
            foodStorage.oneOffDemand(this._foodLost, 'rats in storage');
        }
        this.lastBonuses = [];
        this.choiceApplied = false;
        this.appliedChoice = null;
    }
    end_() {
        this.lastBonuses = null;
        this.choiceApplied = false;
        this.appliedChoice = null;
    }
}

export class NomadsArrive extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "nomads arrive",
            checkEveryAvg: daysInYear * 3,
            variance: 0.4,
            eventDuration: 1,
            forcePause: true,
            ...props
        });
        this.nomadGroupSize = 0;
        this._robGold = 0;
    }
    eventShouldFire_() { return successToTruthy(rollSuccess(0.25)); }
    getBonuses() { return []; }
    // Override fire_() to freeze the nomad group size at fire time (not in getEventChoices,
    // which is called every render and would re-roll the size each time the modal re-renders).
    fire_() {
        const settlement = this.settlements[0];
        const pop = settlement.populationSizeExternal ? settlement.populationSizeExternal.currentValue : 50;
        // Cap at 10% of current population, minimum 3
        const maxFromPop = Math.max(3, Math.floor(pop * 0.1));
        this.nomadGroupSize = Math.min(maxFromPop, Math.round(5 + Math.random() * 10)); // 5–15 nomads, capped
        this._robGold = Math.round(this.nomadGroupSize * 2);
        Logger.info(`Nomads arrive: group size ${this.nomadGroupSize} (pop cap: ${maxFromPop})`, { day: this.timer.currentValue });
        // Reset choice state (mirrors what the else branch in SettlementEvent.fire() does)
        this.deactivateBonusesAndEventEffects();
        this.choiceApplied = false;
        this.appliedChoice = null;
        this.lastBonuses = [];
    }
    getEventChoices() {
        const settlement = this.settlements[0];
        // Use the frozen nomadGroupSize set at fire time — do NOT re-roll here
        const choices = [
            new EventChoice({name: `Take them in (+${this.nomadGroupSize} population)`, effects: [
                new ChangePopulationBonus({ name: "nomads taken in", amount: this.nomadGroupSize }),
                new TemporaryHappinessBonus({
                    name: "disruption from nomads", amount: -0.05,
                    duration: Math.round(daysInYear * 0.25), timer: this.timer
                }),
                new TemporaryLocalLegitimacyBonus({
                    name: "nobles unhappy about nomads", amount: -0.03,
                    duration: Math.round(daysInYear * 0.2), timer: this.timer
                })
            ]}),
            new EventChoice({name: "Send them away", effects: []})
        ];
        // Rob them — only available if army strength is sufficient
        const armyStrength = settlement.armyStrength ? settlement.armyStrength.currentValue : 0;
        const robThreshold = this.nomadGroupSize * 1.5;
        if (armyStrength >= robThreshold) {
            choices.push(new EventChoice({name: `Rob them (gain ~${this._robGold} gold, reduces future nomad visits)`, effects: [
                new TemporaryLocalLegitimacyBonus({
                    name: "reputation for robbing nomads", amount: -0.04,
                    duration: daysInYear * 2, timer: this.timer
                })
            ]}));
        }
        return choices;
    }
    applyChoice(eventChoice) {
        super.applyChoice(eventChoice);
        if (eventChoice.name.startsWith("Rob them")) {
            Logger.info(`Nomads robbed: gained ${this._robGold} gold`, { day: this.timer.currentValue, gold: this._robGold });
            this.settlements[0].addToTreasury(this._robGold, 'robbed nomads');
            this.setEventBan(daysInYear * 2);
        } else if (eventChoice.name.startsWith("Take them in")) {
            Logger.info(`Nomads taken in: +${this.nomadGroupSize} population`, { day: this.timer.currentValue, groupSize: this.nomadGroupSize });
        } else {
            Logger.debug('Nomads sent away', { day: this.timer.currentValue });
        }
    }
}
