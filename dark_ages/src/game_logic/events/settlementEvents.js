import { Logger } from "../logger";
import { chooseRandomly, failureText, majorFailureText, majorSuccessText, rollSuccess, successText, successToNumber, successToTruthy } from "../rolling";
import { daysInYear, winter } from "../seasons";
import { ChangePopulationBonus, ChangePriceBonus, CoalDemandBonus, GeneralProductivityBonus, HealthBonus, SimpleSettlementModifier, SpecificBuildingChangeSizeBonus, SpecificBuildingProductivityBonus, TemporaryGeneralProductivityBonus, TemporaryHappinessBonus, TemporaryLocalLegitimacyBonus } from "../settlement/bonus";
import { Farm, HuntingCabin, IronMine } from "../settlement/building";
import { Resources } from "../settlement/resource";
import { Variable, VariableModifier, addition, multiplication, subtraction } from "../UIUtils";
import { roundNumber } from "../utils";
import { Event } from "./event";
import { ChangeEventDuration, EventChoice, ProbabilisticEventChoice, RegularSettlementEvent, TemporaryEventDisabled } from "./oldEvent";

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

export class LocalMiracle extends Event {
    constructor(props) {
        super({ name: "local miracle", checkEvery: daysInYear*4, variance: 0.25, chance: 0.25, eventDuration: daysInYear*1.5, ...props });
    }
    occur() {
        return { effects: [new TemporaryHappinessBonus({ name: "effect of local miracle", amount: 0.2, duration: this.eventDuration.currentValue })] };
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

export class Fire extends Event {
    constructor(props) {
        super({ name: "fire!", checkEvery: daysInYear*3, variance: 0.45, chance: 0.25, eventDuration: 1, pause: true, ...props });
    }
    occur(settlement) {
        const success = rollSuccess(0.15);
        const successNumber = successToNumber(success, 1); // 2, 1, -1 or -2
        const buildings = settlement.getBuildings().filter(building => building.size.currentValue > 0 && building.flammable);
        if (buildings.length === 0) {
            Logger.warn("Couldn't find a building to burn, this is weird");
            return {};
        }
        const building = chooseRandomly(buildings);
        const size = building.size.currentValue;
        const numDestroyed = Math.round(Math.max(1, Math.min(size, (0.3 - 0.2*successNumber)*size)));
        const effects = [new SpecificBuildingChangeSizeBonus({ building: building.name, amount: -numDestroyed })];
        if (!successToTruthy(success)) {
            const numDead = Math.round(Math.max(1, Math.min(10, size*(0.5 - successNumber))));
            effects.push(
                new ChangePopulationBonus({ name: "death from fire", amount: -numDead }),
                new TemporaryHappinessBonus({ name: "grieving death from fire", amount: 0.04*successNumber, duration: daysInYear*1.5 })
            );
        }
        return { effects };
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

/** Happens every year, to all settlements at once. So this belongs to the game, and event bans don't affect it. */
export class HarvestEvent extends Event {
    constructor({ forceGoodNextHarvest = false, addGameMessage = () => {}, ...props }) {
        super({ name: "harvest event", checkEvery: daysInYear, ...props });
        this.lastChecked = -this.checkEvery; // So that it happens on the first day of the year
        this.forceGoodNextHarvest = forceGoodNextHarvest; // The next one will be good (but not excellent)
        this.addGameMessage = addGameMessage;
    }
    occur() {
        const harvestSuccess = this.forceGoodNextHarvest ? successText : rollSuccess(0.7);
        this.forceGoodNextHarvest = false;
        const amount = 0.95 + 0.05*successToNumber(harvestSuccess, 3); // 1.15, 1, 0.9 or 0.75
        const quality = { [majorSuccessText]: 'Excellent', [successText]: 'Good', [failureText]: 'Poor', [majorFailureText]: 'Very Poor' }[harvestSuccess];
        const percentage = Math.round((amount - 1) * 100);
        this.addGameMessage(`🌾 Harvest: ${quality} (farm productivity ${percentage >= 0 ? '+' : ''}${percentage}%)`);
        return {
            harvestSuccess,
            effects: [
                new SpecificBuildingProductivityBonus({ name: "effect of weather on the harvest", building: Farm.name, amount }),
                new ChangePriceBonus({ name: "effect of weather on the harvest", resource: Resources.food, amount: 1/amount }),
            ],
        };
    }
}

export class WarmSpell extends Event {
    constructor(props) {
        super({ name: "warm spell", checkEvery: daysInYear*2, variance: 0.4, chance: 0.3, eventDuration: daysInYear/2, ...props });
    }
    occur() {
        return { effects: [
            new TemporaryHappinessBonus({ name: "warm spell happiness", amount: 0.08, duration: this.eventDuration.currentValue }),
            new CoalDemandBonus({ name: "warm spell coal reduction", amount: 0.7 }),
        ]};
    }
}

export class MerchantBoom extends Event {
    constructor(props) {
        super({ name: "merchant boom", checkEvery: daysInYear*3, variance: 0.35, chance: 0.25, eventDuration: daysInYear/3, ...props });
    }
    occur() {
        return { effects: [new SimpleSettlementModifier({ name: "merchant boom trade factor", variableAccessor: "tradeFactor", variableHumanReadable: "trade factor", amount: 0.3, type: addition })] };
    }
}

export class HuntingGameSurplus extends Event {
    constructor(props) {
        super({ name: "hunting game surplus", checkEvery: daysInYear*2, variance: 0.4, chance: 0.3, eventDuration: daysInYear/2, ...props });
    }
    occur() {
        return { effects: [new SpecificBuildingProductivityBonus({ name: "hunting game surplus", building: HuntingCabin.name, amount: 1.3 })] };
    }
}

export class DryHuntingLands extends Event {
    constructor(props) {
        super({ name: "dry hunting lands", checkEvery: daysInYear*2.5, variance: 0.4, chance: 0.25, eventDuration: 8, ...props });
    }
    occur() {
        return { effects: [new SpecificBuildingProductivityBonus({ name: "dry hunting lands", building: HuntingCabin.name, amount: 0.5 })] };
    }
}

export class Blizzard extends Event {
    constructor(props) {
        super({ name: "blizzard", checkEvery: daysInYear, variance: 0.3, chance: 0.2, eventDuration: 3, ...props });
    }
    canFire() {
        return this.timer.translatedTime.season === winter;
    }
    occur() {
        return { effects: [
            new SpecificBuildingProductivityBonus({ name: "blizzard farm penalty", building: Farm.name, amount: 0.75 }),
            new GeneralProductivityBonus({ name: "blizzard productivity penalty", amount: 0.85 }),
            new CoalDemandBonus({ name: "blizzard coal demand", amount: 1, type: addition }),
            new SimpleSettlementModifier({ name: "blizzard trade penalty", variableAccessor: "tradeFactor", variableHumanReadable: "trade factor", amount: -0.5, type: addition }),
        ]};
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
