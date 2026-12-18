import { failureText, majorFailureText, majorSuccessText, rollSuccess, successText, successToNumber } from "../rolling";
import { MilitaryUnits } from "../settlement/military";
import { Variable, VariableModifier, addition, multiplication } from "../UIUtils";
import { roundNumber } from "../utils";

const BOW_STRENGTH_PER_CASUALTY = 3; // So the stronger side kills more in absolute terms, not just as a proportion
const MELEE_STRENGTH_PER_CASUALTY = 4;
const MAX_ROUNDS = 8;
const FLEE_THRESHOLD = 0.25; // The enemy flees when only this proportion of its strength is left

const MANOEUVRES = {
    [majorSuccessText]: { groundChange: 0.25, text: "Your general executed a brilliant flanking move." },
    [successText]: { groundChange: 0.15, text: "Your forces found a better position." },
    [failureText]: { groundChange: -0.05, text: "The manoeuvre was disrupted." },
    [majorFailureText]: { groundChange: -0.15, text: "The manoeuvre backfired — your lines are exposed." },
};

const toPercentage = number => `${Math.round(number * 100)}%`;
const toSignedPercentage = number => `${number >= 0 ? '+' : ''}${roundNumber(number * 100, 0)}%`;

/** A number in the battle log, which the player can hover over to read the explanation. */
function explained(name, value, explanation) {
    const variable = new Variable({ name, displayRound: 1, startingValue: value - 1 }); // Only a change updates the explanation
    variable.setNewBaseValue(value, explanation);
    return variable;
}

/**
 * The archers or the fighters of an army. The strength has a modifier for each type of unit, and one for the fraction that
 * is still standing. So after casualties the player can still see where the strength comes from.
 */
class Troops {
    constructor(soldierName, strengthName) {
        this.soldierName = soldierName;
        this.count = 0;
        this.startingCount = 0;
        this.partialCasualties = 0; // Carried over to the next round
        this.survivingFraction = new Variable({ name: `${soldierName} survival fraction`, startingValue: 1 });
        this.strength = new Variable({ name: strengthName, startingValue: 0, displayRound: 1,
            modifiers: [new VariableModifier({ variable: this.survivingFraction, type: multiplication })] });
    }
    get fallen() {
        return this.startingCount - this.count;
    }
    add(unitName, count, attack) {
        if (count === 0) return;
        this.count += count;
        this.startingCount += count;
        this.strength.addModifier(new VariableModifier({ name: `${count} ${unitName} (×${attack} each)`, startingValue: count*attack, type: addition }));
    }
    /** Returns how many soldiers fell, always a whole number. */
    takeCasualties(casualties) {
        this.partialCasualties += casualties;
        const fallen = Math.min(this.count, Math.floor(this.partialCasualties));
        this.partialCasualties -= fallen;
        if (fallen > 0) {
            this.count -= fallen;
            this.survivingFraction.setNewBaseValue(this.count / this.startingCount, `${this.count}/${this.startingCount} surviving (${fallen} lost this round)`);
        }
        return fallen;
    }
    /** The casualties that are left over once everybody has fallen. They can only be taken once. */
    takeOverflow() {
        if (this.count > 0) return 0;
        const overflow = this.partialCasualties;
        this.partialCasualties = 0;
        return overflow;
    }
}

class Army {
    constructor(name, strategySkill) {
        this.strategySkill = strategySkill;
        this.bows = new Troops(`${name} archer`, `${name} bow strength`);
        this.melee = new Troops(`${name} fighter`, `${name} melee strength`);
        this.totalStrength = new Variable({ name: `${name} total strength`, startingValue: 0, displayRound: 1, modifiers: [
            new VariableModifier({ variable: this.bows.strength, type: addition }),
            new VariableModifier({ variable: this.melee.strength, type: addition }),
        ]});
    }
    get strategyChance() {
        return Math.min(0.85, Math.max(0.1, this.strategySkill.currentValue));
    }
    rollStrategy() {
        const chance = this.strategyChance;
        return { chance, roll: rollSuccess(chance) };
    }
}

const countUnits = (settlement, unitName) =>
    Math.floor(settlement.resourceStorages.find(({ resource }) => resource.name === unitName).amount.baseValue);

export function buildPlayerArmy(settlement) {
    const army = new Army(settlement.name, settlement.leader.strategy);
    const addUnits = (troops, unitNames) => unitNames.forEach(name => troops.add(name, countUnits(settlement, name), MilitaryUnits.attackValues[name]));
    addUnits(army.bows, MilitaryUnits.bowUnitNames);
    addUnits(army.melee, MilitaryUnits.meleeUnitNames);
    return army;
}

/** The number of bandits depends on the population, or on the number of soldiers if there are many. */
export function buildBanditArmy(settlement) {
    const numSoldiers = MilitaryUnits.allUnitNames.reduce((total, name) => total + countUnits(settlement, name), 0);
    const numBandits = Math.max(Math.floor(settlement.populationSizeExternal.currentValue * 0.15), Math.floor(numSoldiers * 0.8));
    const numSpearmen = Math.floor(numBandits * 0.6);
    const numArchers = Math.floor(numBandits * 0.3);
    const strategy = new Variable({ name: "bandit leader strategy", startingValue: 0.1 + 0.15*Math.random() });
    const army = new Army("Bandit Warband", strategy);
    army.bows.add("bandit shortbowmen", numArchers, 1.2);
    army.melee.add("bandit spearmen", numSpearmen, 1);
    army.melee.add("bandit swordsmen", numBandits - numSpearmen - numArchers, 2);
    return army;
}

/** One battle, from the first skirmish until one side has won. What that means for the settlement is up to the event. */
export class Battle {
    constructor({ playerArmy, enemyArmy }) {
        this.playerArmy = playerArmy;
        this.enemyArmy = enemyArmy;
        this.startingEnemyStrength = enemyArmy.totalStrength.currentValue;
        this.groundAdvantage = new Variable({ name: "Ground advantage", startingValue: 0, // Of the player, negative is good for the enemy
            min: new Variable({ startingValue: -0.5 }), max: new Variable({ startingValue: 0.5 }) });
        this.phase = 'skirmish'; // Or 'clash'
        this.round = 1;
        this.log = []; // [{text, vars}], each {key} in the text stands for the Variable vars[key]
        this.lastRoll = null; // {player, enemy}, the strategy rolls; enemy is null for a manoeuvre
        this.ended = false;
        this.playerWon = false;
        this.playerFled = false;
        this.report = null; // Set by the event when the battle has ended
    }
    /** Plays one round. The action is 'skirmish' or 'move_in' in the skirmish phase, 'clash' or 'manoeuvre' after that, or 'flee'. */
    advance(action) {
        if (action === 'flee') {
            this.ended = true;
            this.playerFled = true;
            return;
        }
        if (action === 'skirmish') {
            this.skirmish();
        } else if (action === 'move_in') {
            this.phase = 'clash';
            this.addToLog(this.describeAdvance(' into the fray'));
            this.fightMelee(true);
        } else if (action === 'clash') {
            this.fightMelee();
        } else if (action === 'manoeuvre') {
            this.manoeuvre();
            this.fightMelee();
        } else {
            throw Error(`unknown action ${action}`);
        }
        this.round++;
        this.endIfDecided();
    }
    addToLog(text, vars = {}) {
        this.log.push({ text, vars });
    }
    changeGroundAdvantage(change, explanation) {
        this.groundAdvantage.setNewBaseValue(this.groundAdvantage.currentValue + change, explanation);
    }
    /** For the log, e.g. ' GA +15%', or nothing if neither side has an advantage */
    getGroundText() {
        const ground = this.groundAdvantage.currentValue;
        return Math.abs(ground) > 0.01 ? ` GA ${toSignedPercentage(ground)}` : '';
    }

    /** The archers shoot at each other, after the leaders have tried to get a better position. */
    skirmish() {
        const player = this.playerArmy.rollStrategy();
        const enemy = this.enemyArmy.rollStrategy();
        this.lastRoll = { player, enemy };
        const groundChange = (successToNumber(player.roll, 0.5) - successToNumber(enemy.roll, 0.5)) * 0.15;
        this.changeGroundAdvantage(groundChange, `Round ${this.round}: player rolled ${player.roll} (chance ${toPercentage(player.chance)}), `
            + `enemy rolled ${enemy.roll} (chance ${toPercentage(enemy.chance)})`);

        const getAttack = (side, { bows }, ground) => explained(`${side} effective bow (round ${this.round})`, bows.strength.currentValue * (1 + ground),
            `${roundNumber(bows.strength.currentValue, 1)} bow strength × (1 ${ground >= 0 ? '+' : ''}${roundNumber(ground, 2)} GA)`);
        const ground = this.groundAdvantage.currentValue;
        const playerEffBow = getAttack('your', this.playerArmy, ground);
        const enemyEffBow = getAttack('enemy', this.enemyArmy, -ground);
        const vars = { playerEffBow, enemyEffBow,
            playerBowDead: this.hit(this.playerArmy.bows, enemyEffBow, BOW_STRENGTH_PER_CASUALTY),
            enemyBowDead: this.hit(this.enemyArmy.bows, playerEffBow, BOW_STRENGTH_PER_CASUALTY),
        };
        const result = groundChange > 0.05 ? "Your general seized the high ground." :
            groundChange < -0.05 ? "The enemy took the better position." : "Neither side gained a positional advantage.";
        this.addToLog(`Skirmish round ${this.round}: ${result}${this.getGroundText()} (your bow {playerEffBow} vs enemy {enemyEffBow}). `
            + `{playerBowDead} of your archers fell, {enemyBowDead} enemy archers fell.`, vars);
        if (this.enemyArmy.bows.count === 0 && this.phase === 'skirmish') {
            this.phase = 'clash';
            this.addToLog("With no archers left, the enemy charges!");
        }
    }
    /** The fighters clash, supported by the archers. The archers only get hurt once there are no fighters left to protect them. */
    fightMelee(isAdvancing = false) {
        const advanceText = isAdvancing ? this.describeAdvance() : ''; // Before anyone falls
        const getAttack = (side, { bows, melee }, bowEffectiveness, ground) => {
            const bowSupport = bows.strength.currentValue * bowEffectiveness * (1 + ground);
            return explained(`${side} total attack (round ${this.round})`, melee.strength.currentValue + bowSupport,
                `melee ${roundNumber(melee.strength.currentValue, 1)} + bow support ${roundNumber(bowSupport, 1)} `
                + `(${toPercentage(bowEffectiveness)} effectiveness, ${toSignedPercentage(ground)} GA)`);
        };
        const ground = this.groundAdvantage.currentValue;
        const playerAttack = getAttack('your', this.playerArmy, isAdvancing ? 0.2 : 0.4, ground);
        const enemyAttack = getAttack('enemy', this.enemyArmy, isAdvancing ? 0.5 : 0.4, -ground);
        const vars = { playerAttack, enemyAttack,
            playerMeleeDead: this.hit(this.playerArmy.melee, enemyAttack, MELEE_STRENGTH_PER_CASUALTY),
            enemyMeleeDead: this.hit(this.enemyArmy.melee, playerAttack, MELEE_STRENGTH_PER_CASUALTY),
            playerBowDead: this.hitUnprotectedArchers(this.playerArmy),
            enemyBowDead: this.hitUnprotectedArchers(this.enemyArmy),
        };
        const archersText = (vars.playerBowDead.currentValue > 0 ? " Without fighters to protect them, {playerBowDead} of your archers fell." : '')
            + (vars.enemyBowDead.currentValue > 0 ? " {enemyBowDead} unprotected enemy archers fell." : '');
        const difference = playerAttack.currentValue - enemyAttack.currentValue;
        const result = difference > 0 ? "Your forces have the upper hand." : difference < 0 ? "The enemy is pressing hard." : "The lines are evenly matched.";
        const groundText = this.getGroundText() && `${this.getGroundText()}.`;
        this.addToLog(`Melee round ${this.round}: ${result}${isAdvancing ? ` ${advanceText}` : ''}${groundText} `
            + `Attack: yours {playerAttack} vs enemy {enemyAttack}. {playerMeleeDead} of your fighters fell, {enemyMeleeDead} enemy fighters fell.${archersText}`, vars);
    }
    /** Moving in, as the player's army is made up: there may be no archers, or no infantry. A sentence. */
    describeAdvance(where = '') {
        const { bows, melee } = this.playerArmy;
        if (melee.count > 0) return bows.count > 0 ? `Your archers hold their fire as your infantry advances${where}.` : `Your infantry advances${where}.`;
        return `Your archers advance${where}, with no infantry to protect them.`;
    }
    /** Returns the number of fallen soldiers, as a Variable for the log. */
    hit(troops, attack, strengthPerCasualty) {
        const fallen = troops.takeCasualties(attack.currentValue / strengthPerCasualty);
        return explained(`${troops.soldierName}s lost (round ${this.round})`, fallen,
            `attack of ${roundNumber(attack.currentValue, 1)} ÷ ${strengthPerCasualty} per casualty`);
    }
    /** The casualties that are left over after the last fighter has fallen are archers. */
    hitUnprotectedArchers({ bows, melee }) {
        const overflow = melee.takeOverflow();
        return explained(`${bows.soldierName}s lost (round ${this.round})`, bows.takeCasualties(overflow),
            `${roundNumber(overflow, 1)} casualties left over after the last fighter had fallen`);
    }
    manoeuvre() {
        const player = this.playerArmy.rollStrategy();
        this.lastRoll = { player, enemy: null };
        const { groundChange, text } = MANOEUVRES[player.roll];
        this.changeGroundAdvantage(groundChange, `manoeuvre: ${player.roll} (chance ${toPercentage(player.chance)})`);
        this.addToLog(text);
    }
    endIfDecided() {
        const playerStrength = this.playerArmy.totalStrength.currentValue;
        const enemyStrength = this.enemyArmy.totalStrength.currentValue;
        if (enemyStrength <= this.startingEnemyStrength * FLEE_THRESHOLD) {
            this.ended = true;
            this.playerWon = true;
            this.addToLog(enemyStrength > 0 ? "⚔ The bandits flee! Victory!" : "⚔ The bandits are defeated! Victory!");
        } else if (playerStrength <= 0 || this.round > MAX_ROUNDS) {
            this.ended = true;
            this.addToLog(playerStrength <= 0 ? "💀 Your forces are overwhelmed!" : "💀 The battle drags on — your forces are exhausted and retreat.");
        }
    }
}
