import { rollSuccess, successToNumber } from "../rolling";
import { daysInYear } from "../seasons";
import { TemporaryHappinessBonus, TemporaryHealthBonus, TemporaryLocalLegitimacyBonus } from "../settlement/bonus";
import { Variable, VariableModifier, addition, multiplication } from "../UIUtils";
import { roundNumber } from "../utils";

/**
 * BattleArmy holds the strength Variables for one side of a battle.
 *
 * Design: rawBowStrength and rawMeleeStrength accumulate the full starting
 * strength via addition modifiers (one per unit type). A separate
 * bowFraction / meleeFraction Variable (starts at 1.0) is multiplied in to
 * produce the effective bowStrength / meleeStrength. Casualties reduce the
 * fraction, so the effective strength correctly reaches 0 when all fighters
 * are dead — even though the raw modifiers still hold the original values.
 *
 * This avoids the previous bug where setNewBaseValue(0) on a Variable that
 * still had addition modifiers would produce currentValue = 0 + sum(modifiers)
 * instead of 0.
 */
class BattleArmy {
    constructor({ name, isPlayer }) {
        this.name = name;
        this.isPlayer = isPlayer;

        // Design: bowStrength and meleeStrength accumulate unit contributions as
        // addition modifiers (one per unit type, added during build). A separate
        // bowCasualtyFraction / meleeCasualtyFraction Variable (starts at 1.0) is
        // applied as a multiplication modifier. Casualties update the fraction Variable,
        // so the tooltip always shows the full unit breakdown AND the surviving fraction.
        //
        // Example tooltip for bowStrength:
        //   base: 0
        //   + 3 short bows (×1.2 each): 3.6
        //   + 2 war bows (×2.5 each): 5.0
        //   × surviving fraction (2/5 archers): 0.4
        //   = 3.44

        // Fraction Variables — start at 1.0 (no casualties yet)
        this.bowCasualtyFraction   = new Variable({ name: `${name} archer survival fraction`,  startingValue: 1, displayRound: 2 });
        this.meleeCasualtyFraction = new Variable({ name: `${name} fighter survival fraction`, startingValue: 1, displayRound: 2 });

        // Strength Variables — unit modifiers added during build, fraction applied as multiplication
        this.bowStrength   = new Variable({ name: `${name} bow strength`,   startingValue: 0, displayRound: 1,
            modifiers: [ new VariableModifier({ variable: this.bowCasualtyFraction,   type: multiplication }) ] });
        this.meleeStrength = new Variable({ name: `${name} melee strength`, startingValue: 0, displayRound: 1,
            modifiers: [ new VariableModifier({ variable: this.meleeCasualtyFraction, type: multiplication }) ] });

        this.totalStrength = new Variable({
            name: `${name} total strength`,
            startingValue: 0,
            displayRound: 1,
            modifiers: [
                new VariableModifier({ variable: this.bowStrength,   type: addition }),
                new VariableModifier({ variable: this.meleeStrength, type: addition }),
            ]
        });

        this.bowCount   = 0;  // number of archer units remaining
        this.meleeCount = 0;  // number of melee units remaining
        this.startingBowCount   = 0;
        this.startingMeleeCount = 0;

        // strategySkill: for the player army this is set to the leader's actual
        // strategy Variable (so the tooltip shows the full breakdown from traits/culture).
        // For the enemy army a plain Variable is used.
        this.strategySkill = null; // set by buildPlayerArmy / buildBanditArmy
    }

    /**
     * Call after all units have been added. Records starting counts.
     * The fraction Variables start at 1.0 so no further action needed.
     */
    finalise() {
        this.startingBowCount   = this.bowCount;
        this.startingMeleeCount = this.meleeCount;
    }

    /**
     * Apply bow casualties. `dead` is the integer number of archers killed.
     * Updates the bowCasualtyFraction Variable so the tooltip shows the surviving fraction.
     */
    applyBowCasualties(dead) {
        if (dead <= 0) return;
        const newCount = Math.max(0, this.bowCount - dead);
        const fraction = this.startingBowCount > 0 ? newCount / this.startingBowCount : 0;
        this.bowCasualtyFraction.setNewBaseValue(
            fraction,
            `${newCount}/${this.startingBowCount} archers surviving (${dead} lost this round)`
        );
        this.bowCount = newCount;
    }

    /**
     * Apply melee casualties. `dead` is the integer number of melee fighters killed.
     * Updates the meleeCasualtyFraction Variable so the tooltip shows the surviving fraction.
     */
    applyMeleeCasualties(dead) {
        if (dead <= 0) return;
        const newCount = Math.max(0, this.meleeCount - dead);
        const fraction = this.startingMeleeCount > 0 ? newCount / this.startingMeleeCount : 0;
        this.meleeCasualtyFraction.setNewBaseValue(
            fraction,
            `${newCount}/${this.startingMeleeCount} fighters surviving (${dead} lost this round)`
        );
        this.meleeCount = newCount;
    }

    // Convenience getters used by resolveSkirmishRound / resolveMeleeRound
    get startingBowStrength()   { return this.bowStrength.currentValue   / (this.bowCasualtyFraction.currentValue   || 1); }
    get startingMeleeStrength() { return this.meleeStrength.currentValue / (this.meleeCasualtyFraction.currentValue || 1); }
}

export function buildPlayerArmy(settlement) {
    const army = new BattleArmy({ name: settlement.name, isPlayer: true });

    const BOW_UNITS = [
        { name: 'short bows', attack: 1.2 },
        { name: 'war bows',   attack: 2.5 },
        { name: 'long bows',  attack: 4.0 },
    ];
    BOW_UNITS.forEach(({ name, attack }) => {
        const rs = settlement.resourceStorages.find(rs => rs.resource.name === name);
        const count = rs ? Math.floor(rs.amount.baseValue) : 0;
        if (count > 0) {
            army.bowStrength.addModifier(new VariableModifier({
                name: `${count} ${name} (×${attack} each)`,
                startingValue: count * attack,
                type: addition
            }));
            army.bowCount += count;
        }
    });

    const MELEE_UNITS = [
        { name: 'stone spears', attack: 0.6 }, { name: 'stone swords', attack: 0.9 },
        { name: 'iron spears',  attack: 1.2 }, { name: 'iron swords',  attack: 1.8 },
        { name: 'steel spears', attack: 2.0 }, { name: 'steel short swords', attack: 4.0 },
        { name: 'steel long swords', attack: 10.0 },
    ];
    MELEE_UNITS.forEach(({ name, attack }) => {
        const rs = settlement.resourceStorages.find(rs => rs.resource.name === name);
        const count = rs ? Math.floor(rs.amount.baseValue) : 0;
        if (count > 0) {
            army.meleeStrength.addModifier(new VariableModifier({
                name: `${count} ${name} (×${attack} each)`,
                startingValue: count * attack,
                type: addition
            }));
            army.meleeCount += count;
        }
    });

    // Only armed units fight — no unarmed civilian mobilisation.

    // Strategy: use the leader's actual strategy Variable directly so the tooltip
    // shows the full breakdown (traits, culture bonuses, etc.) just like the character page.
    if (settlement.leader && settlement.leader.strategy) {
        army.strategySkill = settlement.leader.strategy;
    } else {
        army.strategySkill = new Variable({ name: 'leader strategy', startingValue: 0, displayRound: 2 });
    }

    army.finalise();
    return army;
}

export function buildBanditArmy(settlement) {
    const pop = settlement.populationSizeExternal.currentValue;
    // Count all player military units
    const militaryNames = ['stone spears','stone swords','iron spears','iron swords','steel spears','steel short swords','steel long swords','short bows','war bows','long bows'];
    let playerUnitCount = 0;
    for (const name of militaryNames) {
        const rs = settlement.resourceStorages.find(rs => rs.resource.name === name);
        if (rs) playerUnitCount += Math.floor(rs.amount.baseValue);
    }
    const banditCount = Math.max(
        Math.floor(pop * 0.15),
        Math.floor(playerUnitCount * 0.8)
    );

    const spearCount = Math.floor(banditCount * 0.6);
    const bowCount   = Math.floor(banditCount * 0.3);
    const swordCount = banditCount - spearCount - bowCount;
    const banditStrategy = 0.1 + Math.random() * 0.15;

    const army = new BattleArmy({ name: "Bandit Warband", isPlayer: false });
    if (bowCount > 0) {
        army.bowStrength.addModifier(new VariableModifier({
            name: `${bowCount} bandit shortbowmen (×1.2 each)`,
            startingValue: bowCount * 1.2, type: addition
        }));
    }
    if (spearCount > 0) {
        army.meleeStrength.addModifier(new VariableModifier({
            name: `${spearCount} bandit spearmen (×1.0 each)`,
            startingValue: spearCount * 1.0, type: addition
        }));
    }
    if (swordCount > 0) {
        army.meleeStrength.addModifier(new VariableModifier({
            name: `${swordCount} bandit swordsmen (×2.0 each)`,
            startingValue: swordCount * 2.0, type: addition
        }));
    }
    army.strategySkill = new Variable({
        name: 'bandit leader strategy',
        startingValue: banditStrategy,
        displayRound: 2
    });
    army.bowCount   = bowCount;
    army.meleeCount = spearCount + swordCount;

    army.finalise();
    return army;
}

export function resolveSkirmishRound(state) {
    const { playerArmy, enemyArmy } = state;

    const playerStratChance = Math.min(0.85, Math.max(0.1, playerArmy.strategySkill.currentValue));
    const enemyStratChance  = Math.min(0.85, Math.max(0.1, enemyArmy.strategySkill.currentValue));
    const playerStratRoll = rollSuccess(playerStratChance);
    const enemyStratRoll  = rollSuccess(enemyStratChance);
    const playerStratNum  = successToNumber(playerStratRoll, 0.5);
    const enemyStratNum   = successToNumber(enemyStratRoll,  0.5);
    const groundDelta     = (playerStratNum - enemyStratNum) * 0.15;

    state.groundAdvantage.setNewBaseValue(
        Math.max(-0.5, Math.min(0.5, state.groundAdvantage.currentValue + groundDelta)),
        `Round ${state.round}: player rolled ${playerStratRoll} (chance ${Math.round(playerStratChance*100)}%), enemy rolled ${enemyStratRoll} (chance ${Math.round(enemyStratChance*100)}%)`
    );

    const ga = state.groundAdvantage.currentValue;
    const playerEffBow = playerArmy.bowStrength.currentValue * (1 + ga);
    const enemyEffBow  = enemyArmy.bowStrength.currentValue  * (1 - ga);

    // Casualties are proportional to the attacker's effective bow strength.
    // A constant "cost per casualty" (bowCostPerCasualty) converts attack strength → dead archers.
    // This means the stronger side always kills more in absolute terms — not just proportionally.
    const bowCostPerCasualty = 3.0; // attack strength needed to kill one archer per round
    state.playerBowCasualties += enemyEffBow / bowCostPerCasualty;
    state.enemyBowCasualties  += playerEffBow / bowCostPerCasualty;
    // Cap dead at remaining count
    const playerBowDead = Math.min(playerArmy.bowCount, Math.floor(state.playerBowCasualties));
    const enemyBowDead  = Math.min(enemyArmy.bowCount,  Math.floor(state.enemyBowCasualties));
    state.playerBowCasualties -= playerBowDead;
    state.enemyBowCasualties  -= enemyBowDead;

    playerArmy.applyBowCasualties(playerBowDead);
    enemyArmy.applyBowCasualties(enemyBowDead);
    state.totalPlayerBowDead = (state.totalPlayerBowDead || 0) + playerBowDead;

    const groundText = groundDelta > 0.05 ? "Your general seized the high ground." :
                       groundDelta < -0.05 ? "The enemy took the better position." :
                       "Neither side gained a positional advantage.";
    // Store roll info for UI display
    state.lastSkirmishRoll = { playerStratRoll, enemyStratRoll, playerStratChance, enemyStratChance, groundDelta };

    // Build per-round Variables for the log so the player can hover for breakdowns
    const gaSign = ga >= 0 ? '+' : '';
    const gaLabel = Math.abs(ga) > 0.01 ? ` GA ${gaSign}${roundNumber(ga * 100, 0)}%` : '';

    const playerEffBowVar = new Variable({ name: `your effective bow (round ${state.round})`, startingValue: playerEffBow, displayRound: 1 });
    playerEffBowVar.setNewBaseValue(playerEffBow,
        `${roundNumber(playerArmy.bowStrength.currentValue, 1)} bow strength × (1 ${ga >= 0 ? '+' : ''}${roundNumber(ga, 2)} GA)`);

    const enemyEffBowVar = new Variable({ name: `enemy effective bow (round ${state.round})`, startingValue: enemyEffBow, displayRound: 1 });
    enemyEffBowVar.setNewBaseValue(enemyEffBow,
        `${roundNumber(enemyArmy.bowStrength.currentValue, 1)} bow strength × (1 ${(-ga) >= 0 ? '+' : ''}${roundNumber(-ga, 2)} GA)`);

    const playerBowDeadVar = new Variable({ name: `your archers lost (round ${state.round})`, startingValue: playerBowDead, displayRound: 0 });
    playerBowDeadVar.setNewBaseValue(playerBowDead,
        `enemy effective bow ${roundNumber(enemyEffBow, 1)} ÷ ${bowCostPerCasualty} cost-per-casualty`);

    const enemyBowDeadVar = new Variable({ name: `enemy archers lost (round ${state.round})`, startingValue: enemyBowDead, displayRound: 0 });
    enemyBowDeadVar.setNewBaseValue(enemyBowDead,
        `your effective bow ${roundNumber(playerEffBow, 1)} ÷ ${bowCostPerCasualty} cost-per-casualty`);

    state.log.push({
        text: `Skirmish round ${state.round}: ${groundText}${gaLabel} (your bow {playerEffBow} vs enemy {enemyEffBow}). {playerBowDead} of your archers fell, {enemyBowDead} enemy archers fell.`,
        vars: { playerEffBow: playerEffBowVar, enemyEffBow: enemyEffBowVar, playerBowDead: playerBowDeadVar, enemyBowDead: enemyBowDeadVar }
    });
    state.round++;
}

export function resolveMeleeRound(state, firstRoundPenalty) {
    const { playerArmy, enemyArmy } = state;
    const ga = state.groundAdvantage.currentValue;

    // Bows fire at infantry at 40% effectiveness (first round: player bows at 20%, enemy at 50%)
    const playerBowMult = firstRoundPenalty ? 0.2 : 0.4;
    const enemyBowMult  = firstRoundPenalty ? 0.5 : 0.4;

    const playerBowVsMelee = playerArmy.bowStrength.currentValue * playerBowMult * (1 + ga);
    const enemyBowVsMelee  = enemyArmy.bowStrength.currentValue  * enemyBowMult  * (1 - ga);

    const playerTotalAttack = playerArmy.meleeStrength.currentValue + playerBowVsMelee;
    const enemyTotalAttack  = enemyArmy.meleeStrength.currentValue  + enemyBowVsMelee;

    // Casualties are proportional to the attacker's total attack strength.
    // A constant "cost per casualty" converts attack strength → dead fighters per round.
    // This means the stronger side always kills more in absolute terms — not just proportionally.
    const meleeCostPerCasualty = 4.0; // attack strength needed to kill one fighter per round
    state.playerMeleeCasualties = (state.playerMeleeCasualties || 0) + enemyTotalAttack / meleeCostPerCasualty;
    state.enemyMeleeCasualties  = (state.enemyMeleeCasualties  || 0) + playerTotalAttack / meleeCostPerCasualty;
    // Cap dead at remaining count
    const playerMeleeDead = Math.min(playerArmy.meleeCount, Math.floor(state.playerMeleeCasualties));
    const enemyMeleeDead  = Math.min(enemyArmy.meleeCount,  Math.floor(state.enemyMeleeCasualties));
    state.playerMeleeCasualties -= playerMeleeDead;
    state.enemyMeleeCasualties  -= enemyMeleeDead;

    playerArmy.applyMeleeCasualties(playerMeleeDead);
    enemyArmy.applyMeleeCasualties(enemyMeleeDead);
    state.totalPlayerMeleeDead = (state.totalPlayerMeleeDead || 0) + playerMeleeDead;

    const advantage = playerTotalAttack > enemyTotalAttack ? "Your forces have the upper hand." :
                      playerTotalAttack < enemyTotalAttack ? "The enemy is pressing hard." :
                      "The lines are evenly matched.";
    const bowNote = firstRoundPenalty ? " Your archers hold their fire as your infantry advances." : "";
    // Store roll info for UI display
    state.lastMeleeRound = { playerTotalAttack, enemyTotalAttack, playerBowVsMelee, enemyBowVsMelee, ga };

    // Build per-round Variables for the log so the player can hover for breakdowns
    const gaSign = ga >= 0 ? '+' : '';
    const gaLabel = Math.abs(ga) > 0.01 ? ` GA ${gaSign}${roundNumber(ga * 100, 0)}%.` : '';

    const playerAttackVar = new Variable({ name: `your total attack (round ${state.round})`, startingValue: playerTotalAttack, displayRound: 1 });
    playerAttackVar.setNewBaseValue(playerTotalAttack,
        `melee ${roundNumber(playerArmy.meleeStrength.currentValue, 1)} + bow support ${roundNumber(playerBowVsMelee, 1)} (${Math.round(playerBowMult * 100)}% effectiveness${Math.abs(ga) > 0.01 ? `, ${gaSign}${roundNumber(ga * 100, 0)}% GA` : ''})`);

    const enemyAttackVar = new Variable({ name: `enemy total attack (round ${state.round})`, startingValue: enemyTotalAttack, displayRound: 1 });
    enemyAttackVar.setNewBaseValue(enemyTotalAttack,
        `melee ${roundNumber(enemyArmy.meleeStrength.currentValue, 1)} + bow support ${roundNumber(enemyBowVsMelee, 1)} (${Math.round(enemyBowMult * 100)}% effectiveness${Math.abs(ga) > 0.01 ? `, ${gaSign}${roundNumber(-ga * 100, 0)}% GA` : ''})`);

    const playerMeleeDeadVar = new Variable({ name: `your soldiers lost (round ${state.round})`, startingValue: playerMeleeDead, displayRound: 0 });
    playerMeleeDeadVar.setNewBaseValue(playerMeleeDead,
        `enemy attack ${roundNumber(enemyTotalAttack, 1)} ÷ ${meleeCostPerCasualty} cost-per-casualty`);

    const enemyMeleeDeadVar = new Variable({ name: `enemy soldiers lost (round ${state.round})`, startingValue: enemyMeleeDead, displayRound: 0 });
    enemyMeleeDeadVar.setNewBaseValue(enemyMeleeDead,
        `your attack ${roundNumber(playerTotalAttack, 1)} ÷ ${meleeCostPerCasualty} cost-per-casualty`);

    state.log.push({
        text: `Melee round ${state.round}: ${advantage}${bowNote}${gaLabel} Attack: yours {playerAttack} vs enemy {enemyAttack}. {playerMeleeDead} of your soldiers fell, {enemyMeleeDead} enemy soldiers fell.`,
        vars: { playerAttack: playerAttackVar, enemyAttack: enemyAttackVar, playerMeleeDead: playerMeleeDeadVar, enemyMeleeDead: enemyMeleeDeadVar }
    });
    state.round++;
}

/** The effects on mood, health and legitimacy. The dead have already been removed from the population. */
export function applyBattleAftermath(settlement, playerWon, playerFled, civilianDeaths, timer) {
    const pop = settlement.populationSizeExternal.currentValue;
    const deathRate = civilianDeaths / Math.max(1, pop);

    if (playerWon) {
        settlement.activateBonus(new TemporaryHappinessBonus({
            name: "victory celebration", amount: 0.06,
            duration: daysInYear, timer
        }));
        settlement.activateBonus(new TemporaryLocalLegitimacyBonus({
            name: "defended the settlement", amount: 0.05,
            duration: daysInYear * 2, timer
        }));
    } else {
        const happinessPenalty = -(0.1 + deathRate * 0.5);
        const healthPenalty    = -(0.05 + deathRate * 0.3);
        settlement.activateBonus(new TemporaryHappinessBonus({
            name: "mourning battle losses", amount: happinessPenalty,
            duration: daysInYear, timer
        }));
        settlement.activateBonus(new TemporaryHealthBonus({
            name: "injuries from battle", amount: healthPenalty,
            duration: Math.round(daysInYear * 0.5), timer
        }));
        if (playerFled) {
            settlement.activateBonus(new TemporaryLocalLegitimacyBonus({
                name: "fled from battle", amount: -0.08,
                duration: daysInYear, timer
            }));
        }
    }
}
