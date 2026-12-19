import { Logger } from "../logger";
import { chooseRandomly, majorSuccessText, rollSuccess, successText, successToNumber, successToQualityText, successToTruthy } from "../rolling";
import { daysInYear, winter } from "../seasons";
import { ChangePopulationBonus, ChangePriceBonus, CoalDemandBonus, GeneralProductivityBonus, HealthBonus, SimpleSettlementModifier, SpecificBuildingChangeSizeBonus, SpecificBuildingProductivityBonus, TemporaryGeneralProductivityBonus, TemporaryHappinessBonus, TemporaryLocalLegitimacyBonus } from "../settlement/bonus";
import { Farm, HuntingCabin, IronMine } from "../settlement/building";
import { Resources } from "../settlement/resource";
import { Variable, VariableModifier, addition, max, multiplication, subtraction } from "../UIUtils";
import { titleCase } from "../utils";
import { ChangeEventDuration, Event, EventChoice, ProbabilisticEventChoice, TemporaryEventDisabled, blockOpposite, getSkillChance } from "./event";

/** Destroys a part of the building, rounded up: at least 1, but never more than there is. */
function destroyPartOfBuilding(building, proportion) {
    const size = building.size.currentValue;
    return new SpecificBuildingChangeSizeBonus({ building: building.id, displayName: building.displayName, amount: -Math.min(size, Math.max(1, Math.round(0.5 + size * proportion))) });
}

/** Never more than there are, so that the text says how many really die */
const countDeaths = ChangePopulationBonus.countDeaths;

export class CropBlight extends Event {
    static name = "CropBlight";
    constructor(props) {
        super({ name: "crop blight", checkEvery: daysInYear, variance: 0.45, chance: 0.2, eventDuration: daysInYear/2, forcePause: true, ...props });
    }
    occur(settlement) {
        return {
            effects: [new SpecificBuildingProductivityBonus({ name: "effect of crop blight", building: Farm.name, amount: 0.9 - 0.2*Math.random() })],
            choices: [
                new EventChoice({ name: "Wait it out" }),
                () => new EventChoice({ name: "Destroy some fields to limit the damage", effects: [
                    destroyPartOfBuilding(settlement.getBuildingByName(Farm.name), 0.2),
                    new ChangeEventDuration({ amount: 0.5 }),
                ]}),
            ],
        };
    }
}

export class LocalMiracle extends Event {
    static name = "LocalMiracle";
    constructor(props) {
        super({ name: "local miracle", checkEvery: daysInYear*4, variance: 0.25, chance: 0.25, eventDuration: daysInYear*1.5, ...props });
    }
    occur() {
        return { effects: [new TemporaryHappinessBonus({ name: "effect of local miracle", amount: 0.2, duration: this.eventDuration.currentValue })] };
    }
}

export class MineShaftCollapse extends Event {
    static name = "MineShaftCollapse";
    constructor(props) {
        super({ name: "iron mine shaft collapse", checkEvery: daysInYear*2, variance: 0.5, chance: 0.2, eventDuration: 1, forcePause: true, ...props });
    }
    canFire(settlement) {
        return settlement.getBuildingByName(IronMine.name).size.currentValue > 0;
    }
    occur(settlement) {
        const mine = settlement.getBuildingByName(IronMine.name);
        const numWorkers = mine.filledJobs.currentValue;
        const numDead = countDeaths(settlement, Math.round(Math.min(5, Math.max(1, numWorkers*0.15))));
        return {
            effects: numWorkers === 0 || numDead === 0 ? [] : [ // Nobody dies if nobody was in there
                new ChangePopulationBonus({ name: "death from mine collapse", amount: -numDead }),
                new TemporaryHappinessBonus({ name: "grieving death from mine collapse", amount: -0.03, duration: daysInYear }),
            ],
            choices: [
                () => new EventChoice({ name: "Destroy the dangerous shafts", effects: [destroyPartOfBuilding(mine, 0.3)] }),
                new EventChoice({ name: "Do nothing", effects: [
                    new TemporaryHappinessBonus({ name: "dissapointed at response to mine collapse", amount: -0.05, duration: daysInYear*1.5 }),
                ]}),
            ],
        };
    }
}

export class Fire extends Event {
    static name = "Fire";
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
        const effects = [new SpecificBuildingChangeSizeBonus({ building: building.id, displayName: building.displayName, amount: -numDestroyed })];
        const numDead = countDeaths(settlement, Math.round(Math.max(1, Math.min(10, size*(0.5 - successNumber)))));
        if (!successToTruthy(success) && numDead > 0) {
            effects.push(
                new ChangePopulationBonus({ name: "death from fire", amount: -numDead }),
                new TemporaryHappinessBonus({ name: "grieving death from fire", amount: 0.04*successNumber, duration: daysInYear*1.5 })
            );
        }
        // Which building burned, and how much of it (play test round 3: the effect alone didn't say that it had burned)
        const left = size - numDestroyed;
        const text = `A fire broke out in the ${building.displayName}: ${left === 0 ? `it burned down (size ${size} → 0)` : `size ${size} → ${left}`}.`;
        return { text, effects };
    }
}

const PESTILENCES = [
    { name: "mild", level: 1, damageScale: 0.6, duration: 5, description: "A mild illness is spreading through the settlement." },
    { name: "moderate", level: 2, damageScale: 1, duration: 6, description: "A serious pestilence has broken out." },
    { name: "severe", level: 3, damageScale: 1.6, duration: 7, description: "A devastating plague has struck the settlement." },
];

export class Pestilence extends Event {
    static name = "Pestilence";
    constructor(props) {
        super({ name: "pestilence", checkEvery: daysInYear*4, variance: 0.35, chance: 0.25, eventDuration: 6, forcePause: true, ...props }); // The duration depends on the severity
    }
    occur() {
        const { name, level, damageScale, duration, description } = chooseRandomly(PESTILENCES);
        this.eventDuration.setNewBaseValue(duration, 'pestilence severity');

        // All of these are Variables, so that the player can see in the tooltip of health where the damage comes from
        const severityScale = new Variable({ name: "pestilence severity scale", startingValue: damageScale });
        const severityFloor = new Variable({ name: "pestilence severity floor", startingValue: 0.18*level });
        const rawHealthDamage = new Variable({
            name: "pestilence raw health damage", displayRound: 3,
            startingValue: 3 * 0.07 * (2 - 0.7*successToNumber(rollSuccess(0.5), 2)),
            modifiers: [new VariableModifier({ variable: severityScale, type: multiplication })],
        });
        const healthDamage = new Variable({
            name: "pestilence health damage", displayRound: 3, startingValue: 0,
            max: new Variable({ name: "max health damage", startingValue: 1 }),
            modifiers: [
                new VariableModifier({ variable: rawHealthDamage, type: addition }),
                new VariableModifier({ variable: severityFloor, type: max, customPriority: 6 }), // Whichever is larger
            ],
        });
        const healthModifier = new Variable({
            name: "pestilence health modifier", displayRound: 3, startingValue: 1,
            modifiers: [new VariableModifier({ variable: healthDamage, type: subtraction })],
        });
        return {
            text: `${description} Severity: ${name} (${level}/3) — health reduced to ${Math.round(healthModifier.currentValue * 100)}% for ${duration} days.`,
            effects: [new HealthBonus({ name: "pestilence", amount: healthModifier })],
            choices: [
                new EventChoice({ name: "Do nothing", effects: [
                    new HealthBonus({ name: "pestilence spreading", amount: 0.7 }),
                ]}),
                new EventChoice({ name: "Quarantine the sick", effects: [
                    new GeneralProductivityBonus({ name: "the sick are quarantined", amount: 0.9 }),
                    new HealthBonus({ name: "pestilence slightly spreading", amount: 0.85 }),
                    new ChangeEventDuration({ amount: 0.85 }),
                ]}),
                new EventChoice({ name: "Quarantine the sick and their families", effects: [
                    new GeneralProductivityBonus({ name: "the sick & their family quarantined", amount: 0.7 }),
                    new ChangeEventDuration({ amount: 0.5 }),
                ]}),
            ],
        };
    }
}

export class WolfAttack extends Event {
    static name = "WolfAttack";
    constructor(props) {
        super({ name: "wolf attack", checkEvery: daysInYear*3, variance: 0.35, chance: 0.25, eventDuration: 1, forcePause: true, ...props });
    }
    occur(settlement) {
        const success = rollSuccess(0.4);
        const successNumber = successToNumber(success, 2); // 3, 1, -1 or -3
        const numDead = countDeaths(settlement, Math.round(Math.min(7, Math.max(1, (2 - successNumber)*settlement.populationSizeExternal.currentValue/50))));
        const isLucky = success === majorSuccessText || numDead === 0;
        const huntDeaths = countDeaths(settlement, 1, isLucky ? 0 : numDead);
        return {
            text: isLucky ? "Some wolves attacked and we got lucky, no one was hurt" : "Some wolves attacked and they killed some villagers",
            effects: isLucky ? [] : [
                new ChangePopulationBonus({ name: "death from wolf attack", amount: -numDead }),
                new TemporaryHappinessBonus({ name: "grieving death from wolf attack", amount: 1 + 0.05*(successNumber - 2), type: multiplication, duration: daysInYear }),
            ],
            choices: [
                new EventChoice({ name: "Do nothing", effects: [
                    new TemporaryHappinessBonus({ name: "did nothing about wolf attack", amount: -0.05, duration: daysInYear }),
                ]}),
                new ProbabilisticEventChoice({
                    name: "Hunt the wolves down",
                    successChance: getSkillChance(0.2, settlement.leader.strategy),
                    successEffects: [new TemporaryEventDisabled({ amount: 4*this.checkEveryAvg })],
                    majorFailureEffects: huntDeaths === 0 ? null : [new ChangePopulationBonus({ name: "death from wolf hunting down wolves", amount: -huntDeaths })],
                }),
            ],
        };
    }
}

export class CourtIntrigue extends Event {
    static name = "CourtIntrigue";
    constructor(props) {
        super({ name: "court intrigue", checkEvery: daysInYear*3.5, variance: 0.35, chance: 0.35, eventDuration: 1, forcePause: true, ...props });
    }
    occur(settlement) {
        const plottingDuration = daysInYear*5; // How long the plotting itself weighs on legitimacy
        const changeLegitimacy = (name, amount, duration = daysInYear*15) => new TemporaryLocalLegitimacyBonus({ name: `${name} during court intrigue`, amount, duration });
        // A major failure takes legitimacy only as long as the plotting does (question 95: it was 15 years, and a tester lost the village to it)
        const loseLegitimacy = (name, amount) => changeLegitimacy(name, amount, plottingDuration);
        const changeProductivity = (name, amount, years) =>
            new TemporaryGeneralProductivityBonus({ name: `${name} during court intrigue`, amount, type: multiplication, duration: daysInYear*years });
        return {
            text: "Some nobles are plotting to acquire more power",
            effects: [new TemporaryLocalLegitimacyBonus({ name: "plotting nobles", amount: 0.95, type: multiplication, duration: plottingDuration })],
            choices: [
                new EventChoice({ name: "Do nothing", effects: [changeProductivity("nobles acquired more power", 0.98, 20)] }),
                new ProbabilisticEventChoice({
                    name: "Negotiate with them",
                    successChance: getSkillChance(0.15, settlement.leader.diplomacy),
                    majorSuccessEffects: [
                        new TemporaryEventDisabled({ amount: 2*this.checkEveryAvg }), // As long as for a success
                        changeLegitimacy("consolidated power", 0.1),
                    ],
                    successEffects: [
                        new TemporaryEventDisabled({ amount: 2*this.checkEveryAvg }),
                        changeLegitimacy("negotiated with nobles", 0.05),
                    ],
                    majorFailureEffects: [
                        loseLegitimacy("nobles acquire a lot more power", -0.05),
                        changeProductivity("nobles acquire a lot more power", 0.96, 10),
                    ],
                }),
                new ProbabilisticEventChoice({
                    name: "Use the law to outmanoeuvre them",
                    successChance: getSkillChance(-0.1, settlement.leader.administration),
                    majorSuccessEffects: [
                        new TemporaryEventDisabled({ amount: 5*this.checkEveryAvg }),
                        changeLegitimacy("majorly outmanoeuvred the nobles", 0.1),
                    ],
                    successEffects: [
                        new TemporaryEventDisabled({ amount: 3*this.checkEveryAvg }),
                        changeLegitimacy("outmanoeuvred the nobles", 0.05),
                    ],
                    majorFailureEffects: [loseLegitimacy("outmanoeuvred by the nobles", -0.02)],
                }),
            ],
        };
    }
}

/** Happens every year, to all settlements at once. So this belongs to the game, and event bans don't affect it. */
export class HarvestEvent extends Event {
    static name = "HarvestEvent";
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
        const quality = titleCase(successToQualityText(harvestSuccess)); // The same words as the top bar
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
    static name = "WarmSpell";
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
    static name = "MerchantBoom";
    constructor(props) {
        super({ name: "merchant boom", checkEvery: daysInYear*3, variance: 0.35, chance: 0.25, eventDuration: daysInYear/3, ...props });
    }
    occur() {
        return { text: "Merchants are passing through: trade is easier for a while.", effects: [new SimpleSettlementModifier({ name: "merchant boom trade factor", variableAccessor: "tradeFactor", variableHumanReadable: "trade factor", amount: 0.3, type: addition })] };
    }
}

export class HuntingGameSurplus extends Event {
    static name = "HuntingGameSurplus";
    constructor(props) {
        super({ name: "hunting game surplus", checkEvery: daysInYear*2, variance: 0.4, chance: 0.3, eventDuration: daysInYear/2, ...props });
    }
    occur() {
        return { effects: [new SpecificBuildingProductivityBonus({ name: "hunting game surplus", building: HuntingCabin.name, amount: 1.3 }), ...blockOpposite(this)] };
    }
}

export class DryHuntingLands extends Event {
    static name = "DryHuntingLands";
    constructor(props) {
        super({ name: "dry hunting lands", checkEvery: daysInYear*2.5, variance: 0.4, chance: 0.25, eventDuration: 8, ...props });
    }
    occur() {
        return { effects: [new SpecificBuildingProductivityBonus({ name: "dry hunting lands", building: HuntingCabin.name, amount: 0.5 }), ...blockOpposite(this)] };
    }
}

export class Blizzard extends Event {
    static name = "Blizzard";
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

export class RatsInStorage extends Event {
    static name = "RatsInStorage";
    constructor(props) {
        super({ name: "rats in storage", checkEvery: daysInYear*2, variance: 0.5, chance: 0.2, eventDuration: 1, forcePause: true, ...props });
        this.smallestPartEaten = 0.1;
    }
    getFoodStorage(settlement) {
        return settlement.resourceStorages.find(({ resource }) => resource === Resources.food);
    }
    /** Only if they eat at least one unit: "ate 0 units of food" would stop the clock for nothing */
    canFire(settlement) {
        return Math.round(this.getFoodStorage(settlement).amount.baseValue * this.smallestPartEaten) >= 1;
    }
    occur(settlement) {
        const foodStorage = this.getFoodStorage(settlement);
        const foodLost = Math.round(foodStorage.amount.baseValue * (this.smallestPartEaten + 0.1*Math.random()));
        foodStorage.oneOffDemand(foodLost, 'rats in storage');
        return {
            text: `Rats got into the food stores and ate ${foodLost} units of food.`,
            choices: [new EventChoice({ name: "Acknowledge" })],
        };
    }
}

export class NomadsArrive extends Event {
    static name = "NomadsArrive";
    constructor(props) {
        super({ name: "nomads arrive", checkEvery: daysInYear*3, variance: 0.4, chance: 0.25, eventDuration: 1, forcePause: true, ...props });
    }
    occur(settlement) {
        const maxGroupSize = Math.max(3, Math.floor(settlement.populationSizeExternal.currentValue * 0.1));
        const groupSize = Math.min(maxGroupSize, Math.round(5 + 10*Math.random()));
        const gold = groupSize*2;
        return { choices: [
            new EventChoice({ name: `Take them in (+${groupSize} population)`, effects: [
                new ChangePopulationBonus({ name: "nomads taken in", amount: groupSize }),
                new TemporaryHappinessBonus({ name: "disruption from nomads", amount: -0.05, duration: 3 }),
                new TemporaryLocalLegitimacyBonus({ name: "nobles unhappy about nomads", amount: -0.03, duration: 2 }),
            ]}),
            new EventChoice({ name: "Send them away" }),
            // The player can still arm soldiers to make this possible
            () => settlement.armyStrength.currentValue >= groupSize*1.5 && new EventChoice({
                name: `Rob them (gain ~${gold} gold, reduces future nomad visits)`,
                effects: [new TemporaryLocalLegitimacyBonus({ name: "reputation for robbing nomads", amount: -0.04, duration: daysInYear*2 })],
                onChosen: () => {
                    settlement.addToTreasury(gold, 'robbed nomads');
                    this.setEventBan(daysInYear*2);
                },
            }),
        ]};
    }
}
