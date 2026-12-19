import { failureText, majorFailureText, majorSuccessText, rollSuccess, successText, successToNumber } from "../rolling";
import { MilitaryUnits } from "../settlement/military";
import { Variable, VariableModifier, addition, max, min, multiplication } from "../UIUtils";
import { roundNumber } from "../utils";

const BOW_STRENGTH_PER_CASUALTY = 3; // So the stronger side kills more in absolute terms, not just as a proportion
const MELEE_STRENGTH_PER_CASUALTY = 4;
const MAX_ROUNDS = 8;
const FLEE_THRESHOLD = 0.25; // The enemy flees when only this proportion of its strength is left
const GROUND_ADVANTAGE_LIMITS = [-0.5, 0.5];
const STRATEGY_CHANCE_LIMITS = [0.1, 0.85]; // Even the best general can fail, and the worst can be lucky
/** How much of the bow strength helps in a melee round, with the name in the tooltip */
export const BOW_EFFECTIVENESS = {
    inMelee: { value: 0.4, name: 'bow effectiveness in the melee' },
    whileAdvancing: { value: 0.2, name: 'bow effectiveness while your own infantry advances' },
    atAdvancingTroops: { value: 0.5, name: 'bow effectiveness at troops that advance' },
};

export const MANOEUVRES = {
    [majorSuccessText]: { groundChange: 0.25, text: "Your general executed a brilliant flanking move." },
    [successText]: { groundChange: 0.15, text: "Your forces found a better position." },
    [failureText]: { groundChange: -0.05, text: "The manoeuvre was disrupted." },
    [majorFailureText]: { groundChange: -0.15, text: "The manoeuvre backfired — your lines are exposed." },
};

const toPercentage = number => `${Math.round(number * 100)}%`;
const toSignedPercentage = number => `${number >= 0 ? '+' : ''}${roundNumber(number * 100, 0)}%`;

/**
 * What each move of the player does, and its chances: the tooltips of the battle's buttons, and `options battle` on the
 * command line (question 86). Each line is { text, vars } (see fillInVariables), with `muted` or the `roll` of a manoeuvre for the pop-up.
 * @param fleeing what happens if the player flees (BanditRaid.describeFleeing), if the event says
 */
export function describeBattleMoves({ playerArmy, enemyArmy }, fleeing = null) {
    const { inMelee, whileAdvancing, atAdvancingTroops } = BOW_EFFECTIVENESS;
    const chances = { yourChance: playerArmy.strategyChance, enemyChance: enemyArmy.strategyChance, strategy: playerArmy.strategySkill };
    const line = (text, more = {}) => ({ text, vars: chances, ...more });
    const manoeuvre = roll => line(`${roll[0].toUpperCase() + roll.slice(1)}: ${MANOEUVRES[roll].groundChange > 0 ? '+' : '−'}${toPercentage(Math.abs(MANOEUVRES[roll].groundChange))} ground advantage`, { roll });
    return {
        skirmish: { name: 'Continue skirmishing', lines: [
            line("Both sides' archers exchange fire. Your general and the enemy leader each make a strategy roll to gain ground advantage."),
            line('Your chance of success: {yourChance}', { muted: true }),
            line("The enemy's chance of success: {enemyChance}", { muted: true }),
        ] },
        move_in: { name: 'Move in (melee)', lines: [
            line(`Your infantry advances. Your archers fire at reduced effectiveness (${toPercentage(whileAdvancing.value)}) while the enemy archers fire at increased effectiveness (${toPercentage(atAdvancingTroops.value)}) during the charge.`),
        ] },
        clash: { name: 'Hold the line', lines: [
            line(`Both sides fight in place. Archers fire at ${toPercentage(inMelee.value)} effectiveness into the melee. Casualties are proportional to relative attack strength.`),
        ] },
        manoeuvre: { name: 'Attempt a manoeuvre (strategy check)', lines: [
            line('Your general attempts a flanking move or tactical repositioning. Rolls against your strategy skill.'),
            line('Your strategy: {strategy}', { muted: true }),
            line('Chance of success: {yourChance}', { muted: true }),
            ...[majorSuccessText, successText, failureText, majorFailureText].map(manoeuvre),
            line('Melee combat also resolves this round.', { muted: true }),
        ] },
        flee: { name: 'Flee', lines: [line(fleeing || 'The battle ends, and you lose it.')] },
    };
}

/**
 * A number in the battle log, which the player can hover over to read the explanation. The explanation can be a list,
 * with { text, variable, textPriority: true } for a number in it that has a tooltip of its own.
 */
function explained(name, value, explanation) {
    const variable = new Variable({ name, displayRound: 1, startingValue: value - 1 }); // Only a change updates the explanation
    variable.setNewBaseValue(value, explanation);
    return variable;
}
/** A number of this round, for a tooltip in the log. It doesn't follow the Variable it comes from, as that changes in later rounds */
const fixed = (name, value, type = addition) => new VariableModifier({ name, startingValue: value, type });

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
        this.outsideModifier = null; // See multiplyBy()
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
    /** A multiplier that comes from outside the battle, such as the leader's strategy. Undone by release(). */
    multiplyBy(variable) {
        this.outsideModifier = new VariableModifier({ variable, type: multiplication });
        this.strength.addModifier(this.outsideModifier);
    }
    release() {
        if (this.outsideModifier) this.strength.removeModifier(this.outsideModifier);
        this.outsideModifier = null;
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
        // For a better position in a skirmish, and for a manoeuvre
        const [lowest, highest] = STRATEGY_CHANCE_LIMITS;
        this.strategyChance = new Variable({ name: `${name} chance of success in strategy`, startingValue: 0, displayRound: 2, modifiers: [
            new VariableModifier({ variable: strategySkill, type: addition }),
            new VariableModifier({ name: 'lowest chance', startingValue: lowest, type: max, customPriority: 50 }),
            new VariableModifier({ name: 'highest chance', startingValue: highest, type: min, customPriority: 51 }),
        ]});
    }
    rollStrategy() {
        const chance = this.strategyChance.currentValue;
        return { chance, roll: rollSuccess(chance) };
    }
    /** Stops following Variables from outside the battle, so that nothing is left subscribed to them */
    release() {
        this.bows.release();
        this.melee.release();
        this.strategyChance.setModifiers([]);
    }
}

const countUnits = (settlement, unitName) =>
    Math.floor(settlement.resourceStorages.find(({ resource }) => resource.name === unitName).amount.baseValue);

/**
 * The soldiers of the settlement, with the strategy of its leader, as the army strength of the Military tab (question 53).
 * So the total strength at the start of the battle is that army strength.
 */
export function buildPlayerArmy(settlement) {
    const army = new Army(settlement.name, settlement.leader.strategy);
    const addUnits = (troops, unitNames) => unitNames.forEach(name => troops.add(name, countUnits(settlement, name), MilitaryUnits.attackValues[name]));
    addUnits(army.bows, MilitaryUnits.bowUnitNames);
    addUnits(army.melee, MilitaryUnits.meleeUnitNames);
    const strategyEffect = settlement.armyStrengthStrategyModifier.variable;
    army.bows.multiplyBy(strategyEffect);
    army.melee.multiplyBy(strategyEffect);
    return army;
}

/** What a band of bandits is made of: the proportion of each (rounded down, the swordsmen are the rest) and their attack */
export const BANDITS = {
    spearmen: { name: "bandit spearmen", proportion: 0.6, attack: 1 },
    archers: { name: "bandit shortbowmen", proportion: 0.3, attack: 1.2 },
    swordsmen: { name: "bandit swordsmen", proportion: 0.1, attack: 2 },
};

/** See BanditRaid.getStakes() for how many there are */
export function buildBanditArmy(numBandits) {
    const { spearmen, archers, swordsmen } = BANDITS;
    const numSpearmen = Math.floor(numBandits * spearmen.proportion);
    const numArchers = Math.floor(numBandits * archers.proportion);
    const strategy = new Variable({ name: "bandit leader strategy", startingValue: 0.1 + 0.15*Math.random() });
    const army = new Army("Bandit Warband", strategy);
    army.bows.add(archers.name, numArchers, archers.attack);
    army.melee.add(spearmen.name, numSpearmen, spearmen.attack);
    army.melee.add(swordsmen.name, numBandits - numSpearmen - numArchers, swordsmen.attack);
    return army;
}

/** One battle, from the first skirmish until one side has won. What that means for the settlement is up to the event. */
export class Battle {
    constructor({ playerArmy, enemyArmy }) {
        this.playerArmy = playerArmy;
        this.enemyArmy = enemyArmy;
        this.startingEnemyStrength = enemyArmy.totalStrength.currentValue;
        // Of the player, negative is good for the enemy. Each change is a modifier, so that the tooltip shows all of them
        const [lowest, highest] = GROUND_ADVANTAGE_LIMITS;
        this.groundAdvantage = new Variable({ name: "Ground advantage", startingValue: 0, displayRound: 2,
            min: new Variable({ name: 'lowest ground advantage', startingValue: lowest }), max: new Variable({ name: 'highest ground advantage', startingValue: highest }) });
        this.phase = 'skirmish'; // Or 'clash'
        this.round = 1;
        this.log = []; // [{text, vars}], each {key} in the text stands for the Variable vars[key]
        this.lastRoll = null; // {player, enemy}, the strategy rolls; enemy is null for a manoeuvre
        this.ended = false;
        this.playerWon = false;
        this.playerFled = false;
        this.report = null; // Set by the event when the battle has ended
    }
    /** Once the battle is over and its report closed: stops following the Variables of the settlement and the leader */
    release() {
        this.playerArmy.release();
        this.enemyArmy.release();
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
    /** Adds a modifier with the change. Within the limits, so the tooltip says how much really changed */
    changeGroundAdvantage(change, explanation) {
        const [lowest, highest] = GROUND_ADVANTAGE_LIMITS;
        const before = this.groundAdvantage.currentValue;
        const after = Math.min(highest, Math.max(lowest, before + change));
        const isLimited = Math.abs(after - before - change) > 1e-9;
        this.groundAdvantage.addModifier(fixed(isLimited ? `${explanation} (${toSignedPercentage(change)}, but at most ±${toPercentage(highest)})` : explanation, after - before));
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

        const getAttack = (side, { bows }, ground) => new Variable({ name: `${side} effective bow (round ${this.round})`, startingValue: 0, displayRound: 1, modifiers: [
            fixed(`${side} bow strength`, bows.strength.currentValue),
            fixed(`1 + ${side === 'your' ? 'your' : "the enemy's"} ground advantage`, 1 + ground, multiplication),
        ]});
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
            const bowSupport = new Variable({ name: `${side} bow support (round ${this.round})`, startingValue: 0, displayRound: 1, modifiers: [
                fixed(`${side} bow strength`, bows.strength.currentValue),
                fixed(bowEffectiveness.name, bowEffectiveness.value, multiplication),
                fixed(`1 + ${side === 'your' ? 'your' : "the enemy's"} ground advantage`, 1 + ground, multiplication),
            ]});
            return new Variable({ name: `${side} total attack (round ${this.round})`, startingValue: 0, displayRound: 1, modifiers: [
                fixed(`${side} melee strength`, melee.strength.currentValue),
                new VariableModifier({ variable: bowSupport, type: addition }),
            ]});
        };
        const ground = this.groundAdvantage.currentValue;
        const { inMelee, whileAdvancing, atAdvancingTroops } = BOW_EFFECTIVENESS;
        const playerAttack = getAttack('your', this.playerArmy, isAdvancing ? whileAdvancing : inMelee, ground);
        const enemyAttack = getAttack('enemy', this.enemyArmy, isAdvancing ? atAdvancingTroops : inMelee, -ground);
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
        const [carried, standing] = [troops.partialCasualties, troops.count];
        const fallen = troops.takeCasualties(attack.currentValue / strengthPerCasualty);
        return explained(`${troops.soldierName}s lost (round ${this.round})`, fallen, [
            { text: 'From the', variable: attack, textPriority: true },
            `÷ ${strengthPerCasualty} attack per casualty: ${roundNumber(attack.currentValue / strengthPerCasualty, 2)}`,
            ...this.describeRest(carried, standing, troops.partialCasualties),
        ]);
    }
    /** How the casualties became a whole number, for the tooltip */
    describeRest(carried, standing, carriedOn) {
        return [
            ...(carried > 0 ? [`+ ${roundNumber(carried, 2)} left over from the rounds before`] : []),
            `Rounded down, and at most the ${standing} still standing`,
            ...(carriedOn > 0 ? [`${roundNumber(carriedOn, 2)} carried over to the next round`] : []),
        ];
    }
    /** The casualties that are left over after the last fighter has fallen are archers. */
    hitUnprotectedArchers({ bows, melee }) {
        const overflow = melee.takeOverflow();
        const [carried, standing] = [bows.partialCasualties, bows.count];
        const fallen = bows.takeCasualties(overflow);
        return explained(`${bows.soldierName}s lost (round ${this.round})`, fallen, [
            `${roundNumber(overflow, 2)} casualties left over after the last fighter had fallen`,
            ...(overflow > 0 ? this.describeRest(carried, standing, bows.partialCasualties) : []),
        ]);
    }
    manoeuvre() {
        const player = this.playerArmy.rollStrategy();
        this.lastRoll = { player, enemy: null };
        const { groundChange, text } = MANOEUVRES[player.roll];
        this.changeGroundAdvantage(groundChange, `Round ${this.round}: manoeuvre, ${player.roll} (chance ${toPercentage(player.chance)})`);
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
