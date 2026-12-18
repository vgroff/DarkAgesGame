import { Logger } from "../logger";
import { daysInYear } from "../seasons";
import { ChangePopulationBonus, SpecificBuildingChangeSizeBonus, TemporaryHappinessBonus, TemporaryHealthBonus, TemporaryLocalLegitimacyBonus } from "../settlement/bonus";
import { MilitaryUnits } from "../settlement/military";
import { Resources } from "../settlement/resource";
import { Battle, buildBanditArmy, buildPlayerArmy } from "./battle";
import { Event, EventChoice } from "./event";

export class BanditRaid extends Event {
    static name = "BanditRaid";
    constructor({ battleCasualtyDeathRate = 0.4, ...props }) {
        super({ name: "bandit raid", checkEvery: daysInYear*4, variance: 0.4, chance: 0.3, eventDuration: 1, forcePause: true, ...props });
        this.bannedUntil = daysInYear*2; // Not in the first two years
        this.battleCasualtyDeathRate = battleCasualtyDeathRate; // The other casualties are only injured, and stay in the army
    }
    occur(settlement) {
        return { choices: [
            () => {
                const tribute = Math.round(settlement.populationSizeExternal.currentValue * 0.8);
                return new EventChoice({
                    name: `Pay tribute (costs ${tribute} gold)`,
                    effects: [new TemporaryLocalLegitimacyBonus({ name: "seen as weak for paying tribute", amount: -0.05, duration: daysInYear*4 })],
                    onChosen: () => {
                        settlement.addToTreasury(-tribute, 'paid tribute to bandits');
                        this.occurrence.tributePaid = tribute;
                    },
                });
            },
            new EventChoice({
                name: "Fight them off",
                keepsPaused: true, // Until the player has closed the battle report
                onChosen: () => { this.occurrence.battle = new Battle({ enemyArmy: buildBanditArmy(settlement), playerArmy: buildPlayerArmy(settlement) }); },
            }),
            new EventChoice({
                name: "Do nothing (they will raid)",
                onChosen: () => { this.occurrence.raidSummary = this.raid(settlement); },
            }),
        ]};
    }
    advanceBattle(action) {
        const { battle } = this.occurrence;
        if (battle.ended) return;
        battle.advance(action);
        if (battle.ended) {
            battle.report = this.endBattle(battle, this.settlements[0]);
        }
    }
    /** Deals with the casualties, and with the raid if the battle was lost. Returns what the player reads about it. */
    endBattle({ playerArmy, playerWon, playerFled, round }, settlement) {
        const casualties = playerArmy.bows.fallen + playerArmy.melee.fallen;
        const dead = Math.round(casualties * this.battleCasualtyDeathRate);
        const deadArchers = Math.round(playerArmy.bows.fallen * this.battleCasualtyDeathRate);
        const deadUnitNames = [
            ...settlement.killSoldiers(MilitaryUnits.bowUnitNames, deadArchers),
            ...settlement.killSoldiers(MilitaryUnits.meleeUnitNames, dead - deadArchers),
        ];
        Logger.info(`Battle vs bandits ${playerWon ? 'won' : playerFled ? 'fled' : 'lost'}`, { round, casualties, dead, day: this.timer.currentValue });
        if (playerWon) {
            this.applyEffect(new TemporaryHappinessBonus({ name: "victory celebration", amount: 0.06, duration: daysInYear }));
            this.applyEffect(new TemporaryLocalLegitimacyBonus({ name: "defended the settlement", amount: 0.05, duration: daysInYear*2 }));
        }
        return { casualties, dead, injured: casualties - dead,
            weapons: playerWon ? this.recoverWeapons(settlement, deadUnitNames) : [],
            raidSummary: playerWon ? null : this.raid(settlement, { playerFled, deadSoldiers: dead }),
        };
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
        this.occurrence.battle = null;
        this.resume();
    }
    raid(settlement, { playerFled = false, deadSoldiers = 0 } = {}) {
        // Everything that is kept in the storage building. So not research, labour time or armed soldiers.
        settlement.resourceStorages.filter(({ resource }) => resource.storageMultiplier).forEach(storage =>
            storage.oneOffDemand(storage.amount.baseValue, 'bandit raid')
        );

        const flammable = settlement.getBuildings().filter(building => building.flammable && building.size.currentValue > 0);
        const numDamaged = Math.min(flammable.length, 1 + Math.floor(Math.random() * 3));
        const buildingsDestroyed = [];
        for (let i = 0; i < numDamaged; i++) {
            const [building] = flammable.splice(Math.floor(Math.random() * flammable.length), 1);
            const amount = playerFled ? -Math.min(building.size.currentValue, 2) : -1;
            const sizeBefore = building.size.currentValue;
            this.applyEffect(new SpecificBuildingChangeSizeBonus({ building: building.id, displayName: building.displayName, amount }));
            const sizeAfter = building.size.currentValue;
            buildingsDestroyed.push(`${building.displayName} ${sizeAfter === 0 ? 'destroyed' : `damaged (size ${sizeBefore} → ${sizeAfter})`}`);
        }

        const population = settlement.populationSizeExternal;
        const deathRate = playerFled ? (0.05 + 0.07*Math.random()) * 1.5 : 0.05 + 0.03*Math.random();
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
