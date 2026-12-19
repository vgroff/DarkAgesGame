import { Logger } from "../logger";
import { daysInYear } from "../seasons";
import { ChangePopulationBonus, SpecificBuildingChangeSizeBonus, TemporaryHappinessBonus, TemporaryHealthBonus, TemporaryLocalLegitimacyBonus } from "../settlement/bonus";
import { MilitaryUnits } from "../settlement/military";
import { Resources } from "../settlement/resource";
import { UnaryModifier, Variable, VariableModifier, addition, castInt, multiplication, roundTo, scaledAddition, subtraction } from "../UIUtils";
import { roundNumber } from "../utils";
import { BANDITS, Battle, buildBanditArmy, buildPlayerArmy } from "./battle";
import { Event, EventChoice } from "./event";

/**
 * How many bandits come (question 57): a part of the population, plus 0.25 × the army strength to the power 0.75. So they
 * still grow with the army, but more slowly: a larger army does pay off. For small armies about as many as before.
 */
const BANDITS_PER_INHABITANT = 0.15;
const BANDITS_FROM_ARMY = { scale: 0.25, exponent: 0.75 };
export const TRIBUTE_PER_INHABITANT = 0.8; // Gold. Also in the tutorial
const TRIBUTE_LEGITIMACY = -0.05;
/** A raid: the buildings that burn, and the part of the people who die. If the player fled, more of both. */
const RAID = {
    buildingsDamaged: [1, 3],
    sizeLost: 1, sizeLostAfterFleeing: 2,
    deaths: { lowest: 0.05, random: 0.03 },
    deathsAfterFleeing: { lowest: 0.05, random: 0.07, multiplier: 1.5 },
};
const toPercentage = number => `${roundNumber(number * 100, 1)}%`;

export class BanditRaid extends Event {
    static name = "BanditRaid";
    constructor({ battleCasualtyDeathRate = 0.4, ...props }) {
        super({ name: "bandit raid", checkEvery: daysInYear*4, variance: 0.4, chance: 0.3, eventDuration: 1, forcePause: true, ...props });
        this.bannedUntil = daysInYear*2; // Not in the first two years
        this.battleCasualtyDeathRate = battleCasualtyDeathRate; // The other casualties are only injured, and stay in the army
        // Its text has the stakes, which follow the settlement. Once answered, only the choice and its report are shown, which don't change (question 91)
        this.textOnlyUntilAnswered = true;
        // Made the first time, as they follow the settlement (see getStakes()). They are kept, so they follow it only once.
        this.bandits = null;
        this.tribute = null;
    }
    /** How many bandits come and the tribute they ask. They follow the settlement, also while the player decides (e.g. arms people). */
    getStakes(settlement) {
        if (!this.bandits) {
            const population = settlement.populationSizeExternal;
            this.bandits = new Variable({ name: "bandits", startingValue: 0, displayRound: 0, modifiers: [
                new VariableModifier({ name: "bandits drawn by the people", type: addition, startingValue: 0, modifiers: [
                    new VariableModifier({ variable: population, type: addition }),
                    new VariableModifier({ name: "bandits per inhabitant", startingValue: BANDITS_PER_INHABITANT, type: multiplication }),
                ]}),
                // Grows more slowly than the army
                new VariableModifier({ variable: settlement.armyStrength, type: scaledAddition, ...BANDITS_FROM_ARMY }),
                new UnaryModifier({ type: castInt, customPriority: 100 }),
            ]});
            this.tribute = new Variable({ name: "tribute", startingValue: 0, displayRound: 0, modifiers: [
                new VariableModifier({ variable: population, type: addition }),
                new VariableModifier({ name: "gold per inhabitant", startingValue: TRIBUTE_PER_INHABITANT, type: multiplication }),
                new VariableModifier({ type: roundTo, startingValue: 0, customPriority: 100 }),
            ]});
        }
        return { bandits: this.bandits, tribute: this.tribute };
    }
    occur(settlement) {
        const { bandits, tribute } = this.getStakes(settlement);
        const { spearmen, archers, swordsmen } = BANDITS;
        const { buildingsDamaged: [fewest, most], deaths } = RAID;
        return {
            // What each choice costs, before the player chooses (question 63). The numbers follow the settlement.
            text: [
                `{bandits} bandits threaten ${settlement.name}, against your army strength of {armyStrength}. `
                    + `About ${toPercentage(spearmen.proportion)} of them are spearmen (attack ${spearmen.attack}), ${toPercentage(archers.proportion)} archers `
                    + `(attack ${archers.attack}) and the rest swordsmen (attack ${swordsmen.attack}).`,
                `Pay tribute: {tribute} gold, and you look weak.`,
                `Fight them off: of your soldiers who fall, ${toPercentage(this.battleCasualtyDeathRate)} die and the others are injured. `
                    + `If you lose, they raid as if you had done nothing. ${this.describeFleeing()}`,
                `Do nothing: they take everything in storage, weapons too, but no gold, research, labour time or armed soldiers. `
                    + `They damage ${fewest} to ${most} buildings that can burn, and kill ${toPercentage(deaths.lowest)} to ${toPercentage(deaths.lowest + deaths.random)} of the people.`,
            ],
            vars: { bandits, tribute, armyStrength: settlement.armyStrength },
            choices: [
                () => {
                    const price = tribute.currentValue;
                    return new EventChoice({
                        name: `Pay tribute (costs ${price} gold)`,
                        effects: [new TemporaryLocalLegitimacyBonus({ name: "seen as weak for paying tribute", amount: TRIBUTE_LEGITIMACY, duration: daysInYear*4 })],
                        // You can't spend past 0 (question 58)
                        refuse: () => {
                            const { treasury } = settlement.leader.faction;
                            const gold = treasury.baseValue;
                            if (gold >= price) return false;
                            // The top bar shows the treasury at the end of today, with today's trade (play test round 3)
                            const later = treasury.currentValue > gold + 0.005
                                ? `. The treasury on the top bar, ${roundNumber(treasury.currentValue, 2)}, has today's sales in it, which only come in at the end of the day` : '';
                            return `The tribute is ${price} gold, and you have ${roundNumber(gold, 2)} now${later}`;
                        },
                        onChosen: () => {
                            settlement.addToTreasury(-price, 'paid tribute to bandits');
                            this.occurrence.tributePaid = price;
                        },
                    });
                },
                new EventChoice({
                    name: "Fight them off",
                    keepsPaused: true, // Until the player has closed the battle report
                    refuse: () => settlement.soldiers.currentValue < 1 && "You have no soldiers", // Question 59
                    onChosen: () => {
                        this.occurrence.battle = new Battle({ enemyArmy: buildBanditArmy(bandits.currentValue), playerArmy: buildPlayerArmy(settlement) });
                    },
                }),
                new EventChoice({
                    name: "Do nothing (they will raid)",
                    onChosen: () => { this.occurrence.raidSummary = this.raid(settlement); },
                }),
            ],
        };
    }
    /** What fleeing from the battle costs, for the text of the raid and the Flee button */
    describeFleeing() {
        const { deathsAfterFleeing: fled, sizeLostAfterFleeing } = RAID;
        const [fewest, most] = [fled.lowest * fled.multiplier, (fled.lowest + fled.random) * fled.multiplier];
        return `If you flee, they raid too, but worse: ${toPercentage(fewest)} to ${toPercentage(most)} of the people die, `
            + `each building they damage loses up to ${sizeLostAfterFleeing} sizes, and you lose legitimacy.`;
    }
    advanceBattle(action) {
        const { battle } = this.occurrence;
        if (battle.ended) return;
        battle.advance(action);
        if (battle.ended) {
            battle.report = this.endBattle(battle, this.settlements[0]);
        }
    }
    /**
     * Deals with the casualties, and with the raid if the battle was lost. Returns what the player reads about it. The
     * casualties are also Variables on the battle (`casualties`, `killed`, `injured`), for their tooltips.
     */
    endBattle(battle, settlement) {
        const { playerArmy, playerWon, playerFled, round } = battle;
        const { casualties, killed, injured } = this.countCasualties(playerArmy);
        Object.assign(battle, { casualties, killed, injured });
        const dead = killed.currentValue;
        const deadArchers = Math.round(playerArmy.bows.fallen * this.battleCasualtyDeathRate);
        const deadUnitNames = [
            ...settlement.killSoldiers(MilitaryUnits.bowUnitNames, deadArchers),
            ...settlement.killSoldiers(MilitaryUnits.meleeUnitNames, dead - deadArchers),
        ];
        Logger.info(`Battle vs bandits ${playerWon ? 'won' : playerFled ? 'fled' : 'lost'}`, { round, casualties: casualties.currentValue, dead, day: this.timer.currentValue });
        if (playerWon) {
            this.applyEffect(new TemporaryHappinessBonus({ name: "victory celebration", amount: 0.06, duration: daysInYear }));
            this.applyEffect(new TemporaryLocalLegitimacyBonus({ name: "defended the settlement", amount: 0.05, duration: daysInYear*2 }));
        }
        return { casualties: casualties.currentValue, dead, injured: injured.currentValue,
            weapons: playerWon ? this.recoverWeapons(settlement, deadUnitNames) : [],
            raidSummary: playerWon ? null : this.raid(settlement, { playerFled, deadSoldiers: dead }),
        };
    }
    /** The soldiers who fell, and how many of them die (`battleCasualtyDeathRate`, rounded) or are only injured */
    countCasualties({ bows, melee }) {
        const casualties = new Variable({ name: "casualties", startingValue: 0, displayRound: 0, modifiers: [
            new VariableModifier({ name: "archers who fell", startingValue: bows.fallen, type: addition }),
            new VariableModifier({ name: "fighters who fell", startingValue: melee.fallen, type: addition }),
        ]});
        const killed = new Variable({ name: "killed", startingValue: 0, displayRound: 0, modifiers: [
            new VariableModifier({ variable: casualties, type: addition }),
            new VariableModifier({ name: "part of the fallen who die", startingValue: this.battleCasualtyDeathRate, type: multiplication }),
            new VariableModifier({ type: roundTo, startingValue: 0, customPriority: 100 }),
        ]});
        const injured = new Variable({ name: "injured", startingValue: 0, displayRound: 0, modifiers: [
            new VariableModifier({ variable: casualties, type: addition }),
            new VariableModifier({ variable: killed, type: subtraction }),
        ]});
        return { casualties, killed, injured };
    }
    /**
     * Puts the weapons of the dead back into storage, except for those that broke. What doesn't fit is sold like other
     * overflow, as far as the trade limit allows. Returns the numbers for each type of weapon.
     */
    recoverWeapons(settlement, deadUnitNames) {
        const proportionBroken = 0.2 + 0.1*Math.random();
        const totals = {};
        for (const { resourceName, amount } of deadUnitNames.map(name => MilitaryUnits.weaponCosts[name])) {
            totals[resourceName] = (totals[resourceName] || 0) + amount;
        }
        return Object.entries(totals).map(([resourceName, total]) => {
            const broken = Math.round(total * proportionBroken);
            const didNotFit = settlement.resourceStorages.find(({ resource }) => resource === Resources[resourceName])
                .deliver(total - broken, 'weapons recovered after battle');
            return { name: Resources[resourceName].name, recovered: total - broken, broken, didNotFit };
        });
    }
    closeBattleReport() {
        this.occurrence.battle.release();
        this.occurrence.battle = null;
        this.resume();
    }
    raid(settlement, { playerFled = false, deadSoldiers = 0 } = {}) {
        // Everything that is kept in the storage building. So not research, labour time or armed soldiers.
        settlement.resourceStorages.filter(({ resource }) => resource.storageMultiplier).forEach(storage =>
            storage.oneOffDemand(storage.amount.baseValue, 'bandit raid')
        );

        const flammable = settlement.getBuildings().filter(building => building.flammable && building.size.currentValue > 0);
        const [fewest, most] = RAID.buildingsDamaged;
        const numDamaged = Math.min(flammable.length, fewest + Math.floor(Math.random() * (most - fewest + 1)));
        const buildingsDestroyed = [];
        for (let i = 0; i < numDamaged; i++) {
            const [building] = flammable.splice(Math.floor(Math.random() * flammable.length), 1);
            const amount = -Math.min(building.size.currentValue, playerFled ? RAID.sizeLostAfterFleeing : RAID.sizeLost);
            const sizeBefore = building.size.currentValue;
            this.applyEffect(new SpecificBuildingChangeSizeBonus({ building: building.id, displayName: building.displayName, amount }));
            const sizeAfter = building.size.currentValue;
            buildingsDestroyed.push(`${building.displayName} ${sizeAfter === 0 ? 'destroyed' : `damaged (size ${sizeBefore} → ${sizeAfter})`}`);
        }

        const population = settlement.populationSizeExternal;
        const { deaths, deathsAfterFleeing: fled } = RAID;
        const deathRate = playerFled ? (fled.lowest + fled.random*Math.random()) * fled.multiplier : deaths.lowest + deaths.random*Math.random();
        const civilianDeaths = Math.round(population.currentValue * deathRate);
        // The dead soldiers have already left the population
        const proportionKilled = (deadSoldiers + civilianDeaths) / Math.max(1, population.currentValue + deadSoldiers);
        this.applyEffect(new ChangePopulationBonus({ name: "bandit raid civilian deaths", amount: -civilianDeaths }));

        this.applyEffect(new TemporaryHappinessBonus({ name: "mourning battle losses", amount: -(0.1 + 0.5*proportionKilled), duration: daysInYear }));
        this.applyEffect(new TemporaryHealthBonus({ name: "injuries from battle", amount: -(0.05 + 0.3*proportionKilled), duration: daysInYear/2 }));
        if (playerFled) {
            this.applyEffect(new TemporaryLocalLegitimacyBonus({ name: "fled from battle", amount: -0.08, duration: daysInYear }));
        }
        return { buildingsDestroyed, civilianDeaths };
    }
}
