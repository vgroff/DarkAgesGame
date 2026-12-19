import { Logger } from "../logger";
import { failureText, getProbabilities, majorFailureText, majorSuccessText, rollSuccess, successText } from "../rolling";
import { Bonus, addModifier } from "../settlement/bonus";
import { Variable, VariableModifier, addition, multiplication, roundTo } from "../UIUtils";
import { describeChange, percentagize, randomRange, roundNumber } from "../utils";

/**
 * Replaces each {key} in the text by the number of the Variable vars[key], as the player sees it. Texts with numbers that
 * have tooltips (the battle log, the text of an event) are { text, vars }; the pop-ups show those numbers with their tooltips.
 */
export function fillInVariables(text, vars = {}) {
    return text.replace(/\{(\w+)\}/g, (token, key) => vars[key] ? String(roundNumber(vars[key].currentValue, vars[key].displayRound)) : token);
}

// For debugging. With both set to true, every event happens on day 2.
const forceLastCheckedDebug = false; // Check all events on day 2 (besides the harvest)
const forceFireEvents = false; // Make events happen whenever they are checked

/**
 * Something that can happen to a settlement, again and again. Every `checkEvery` days on average (it varies by the
 * proportion `variance`, so that the player can't predict it) there is a `chance` that it happens.
 *
 * A subclass passes these numbers to the constructor, and says in occur() what happens. It also needs a `static name`, which
 * scenarios use to find it: a production build shortens the names of classes.
 */
export class Event {
    constructor({ name, timer, settlements, checkEvery, variance = 0, chance = 1, eventDuration = checkEvery, forcePause = false, pause = false }) {
        this.name = name;
        this.timer = timer;
        this.settlements = settlements; // The effects apply to all of them, but canFire() and occur() only get the first one
        this.checkEveryAvg = checkEvery;
        this.variance = variance;
        this.chance = chance;
        // Whole days, to the nearest: a shorter duration (e.g. 15% of 5 days) would otherwise end on the same day, as an event
        // ends on the first day that it has lasted its duration
        this.eventDuration = new Variable({ name: "event duration", startingValue: eventDuration, modifiers: [
            new VariableModifier({ type: roundTo, startingValue: 0, customPriority: 100 }),
        ] });
        this.forcePause = forcePause; // Stop the clock until the player has chosen something
        this.pause = pause; // Stop the clock, but the player can start it again

        this.checkEvery = this.pickCheckEvery();
        this.lastChecked = Math.min(-1, forceLastCheckedDebug ? -this.checkEvery : Math.round((-this.checkEvery + 1)*randomRange(0.5, 1)));
        this.bannedUntil = -1e9;
        this.opposite = null; // An event that can't start while this one lasts, and the other way round (see createSettlementEvents)
        this.lastTriggered = null;
        this.lastEnded = null;
        this.read = false;
        this.textOnlyUntilAnswered = false; // Once a choice is made, the text of the occurrence is no longer shown (a bandit raid: its numbers would go on changing, question 91)
        this.occurrence = { text: null, vars: {}, effects: [], choices: [], chosen: null }; // What happened the last time, see fire()
        this.undoFunctions = []; // For the effects that are active now

        this.timer.subscribe(() => this.triggerChecks());
        this.eventDuration.subscribe(() => this.triggerChecks());
    }

    /** Override this if the event isn't always possible. */
    canFire(settlement) {
        return true;
    }
    /**
     * Decides what happens this time. Called once each time, so this is the place to roll dice. Returns any of:
     * - text: what the player reads about it, one line or a list of them. It can have numbers that follow Variables: each
     *   {key} in it is the Variable vars[key] (see fillInVariables), so the player sees the number now, with its tooltip.
     * - vars: the Variables of the text
     * - effects: bonuses (or EventEffects) that are active until the event ends. Permanent and Temporary ones stay longer.
     * - choices: EventChoices for the player. A choice can also be a function that returns the EventChoice, or nothing if it
     *   isn't possible. That is for what can still change while the player decides, such as the number of soldiers. It is
     *   called on every render, so it shouldn't make Variables that depend on other ones.
     * Anything else that is returned is remembered on this.occurrence as well.
     */
    occur(settlement) {
        throw Error("this is an abstract class, extend it");
    }

    pickCheckEvery() {
        return this.variance === 0 ? this.checkEveryAvg : Math.round(this.checkEveryAvg * randomRange(1 - this.variance, 1 + this.variance));
    }
    setEventBan(banLength) { // Disables event for some amount of days
        this.bannedUntil = Math.max(this.bannedUntil, this.timer.currentValue + banLength);
    }
    triggerChecks() {
        if (this.isActive() && this.daysLeft() <= 0) {
            this.end();
        }
        const today = this.timer.currentValue;
        if (!this.isActive() && (today - this.lastChecked) % this.checkEvery === 0) {
            this.lastChecked = today;
            if ((forceFireEvents || this.eventShouldFire()) && today > this.bannedUntil) {
                this.fire();
            }
        }
    }
    eventShouldFire() {
        const shouldFire = this.canFire(this.settlements[0]) && (this.chance === 1 || Math.random() < this.chance);
        this.checkEvery = this.pickCheckEvery();
        return shouldFire;
    }
    isActive() {
        return this.lastTriggered !== null && (this.lastEnded === null || this.lastTriggered >= this.lastEnded);
    }
    daysLeft() {
        return this.eventDuration.currentValue - (this.timer.currentValue - this.lastTriggered);
    }

    /** Makes the event happen now. */
    fire() {
        this.lastTriggered = this.timer.currentValue;
        this.read = false;
        this.undoEffects();
        this.occurrence = { text: null, vars: {}, effects: [], choices: [], chosen: null, ...this.occur(this.settlements[0]) };
        Logger.info(`Event fired: ${this.name}`, { day: this.timer.currentValue, duration: this.eventDuration.currentValue });
        this.collectJobsLost(() => this.occurrence.effects.forEach(effect => {
            effect.setOrigin("Event:" + this.name);
            this.applyEffect(effect);
        }));
        if (this.forcePause) {
            this.timer.forceStopTimer("Event: " + this.name);
        } else if (this.pause) {
            this.timer.stopTimer();
        }
    }
    end() {
        Logger.debug(`Event ended: ${this.name}`, { day: this.timer.currentValue });
        this.lastEnded = this.timer.currentValue;
        this.undoEffects();
    }
    /** Lets the clock run again, after forcePause. */
    resume() {
        if (this.forcePause) {
            this.timer.unforceStopTimer("Event: " + this.name);
        }
    }
    applyEffect(effect) {
        if (effect instanceof EventEffect) {
            this.undoFunctions.push(effect.apply(this));
            return;
        }
        this.settlements.forEach(settlement => {
            settlement.activateBonus(effect);
            this.undoFunctions.push(() => settlement.deactivateBonus(effect));
        });
    }
    /** Runs fn, and then each settlement writes one message about the jobs lost meanwhile (a fire: the building, and the dead) */
    collectJobsLost(fn) {
        this.settlements.reduce((run, settlement) => () => (settlement.collectJobsLost ? settlement.collectJobsLost(run) : run()), fn)();
    }
    undoEffects() {
        const undoFunctions = this.undoFunctions;
        this.undoFunctions = []; // First, because undoing ChangeEventDuration makes the event check itself again
        undoFunctions.forEach(undo => undo && undo());
        this.occurrence.choices.forEach(choice => choice.successChance?.setModifiers([])); // Stop listening to the leader's skills
    }

    getEventChoices() {
        if (this.appliedChoice) {
            return [];
        }
        return this.occurrence.choices.map(choice => typeof choice === 'function' ? choice() : choice).filter(Boolean);
    }
    get appliedChoice() {
        return this.occurrence.chosen;
    }
    applyChoice(choice) {
        if (this.appliedChoice) {
            throw Error("shouldn't apply choice twice");
        }
        this.occurrence.chosen = choice;
        Logger.info(`Event choice applied: ${this.name} → "${choice.name}"`, { day: this.timer.currentValue });
        this.collectJobsLost(() => {
            choice.onChosen();
            choice.roll().forEach(effect => this.applyEffect(effect));
        });
        if (!choice.keepsPaused) {
            this.resume();
        }
    }
    /** All lines are text, with the numbers filled in. With `withVariables`, the lines of the occurrence's text are { text, vars } instead. */
    getText({ withVariables = false } = {}) {
        const { text, vars, effects } = this.occurrence;
        const shown = text && !(this.textOnlyUntilAnswered && this.appliedChoice);
        const lines = shown ? [].concat(text).map(line => withVariables ? { text: line, vars } : fillInVariables(line, vars)) : [];
        return [...lines, this.getHeader(effects.length > 0), ...effects.map(effect => effect.getEffectText())];
    }
    /** Counts down: the days until it ends */
    getHeader(hasEffects) {
        if (!this.isActive()) return `Event ${this.name} is over${hasEffects ? ' and had following effects:' : ''}`;
        const days = Math.ceil(this.daysLeft());
        return `Event ${this.name} will last for ${days} ${days === 1 ? 'day' : 'days'}${hasEffects ? ' and has following effects:' : ''}`;
    }
}

/** An effect on the event itself, instead of on the settlement. */
export class EventEffect extends Bonus {}

export class ChangeEventDuration extends EventEffect {
    constructor({ amount }) {
        super({ name: "Change event duration" });
        this.amount = amount;
    }
    apply(event) {
        return addModifier(event.eventDuration, { name: this.name, startingValue: this.amount, type: multiplication });
    }
    getEffectText() {
        return describeChange('event duration', this.amount);
    }
}

/** Not undone when the event ends. Bans the event itself, or another one (`otherEvent`) */
export class TemporaryEventDisabled extends EventEffect {
    constructor({ amount, otherEvent = null }) {
        super({ name: "Disable event temporarily" });
        this.amount = amount;
        this.otherEvent = otherEvent;
    }
    apply(event) {
        (this.otherEvent || event).setEventBan(this.amount);
    }
    getEffectText() {
        return this.otherEvent ? `The event ${this.otherEvent.name} cannot fire for another ${this.amount} days`
            : `This event cannot fire for another ${this.amount} days`;
    }
}

/** While an event lasts, its opposite (`event.opposite`) can't start (question 85) */
export function blockOpposite(event) {
    return event.opposite ? [new TemporaryEventDisabled({ amount: event.eventDuration.currentValue, otherEvent: event.opposite })] : [];
}

/**
 * Something the player can choose to do about an event.
 * onChosen() is for what isn't an effect. keepsPaused: the event itself calls resume() later, as there is more to come.
 * refuse() says why it can't be chosen now (e.g. "You have no soldiers"), or returns something falsy if it can.
 */
export class EventChoice {
    constructor({ name, effects = [], onChosen = () => {}, keepsPaused = false, refuse = () => null }) {
        this.name = name;
        this.effects = effects;
        this.onChosen = onChosen;
        this.keepsPaused = keepsPaused;
        this.refuse = refuse;
    }
    /** Why it can't be chosen now, or null */
    whyNot() {
        return this.refuse() || null;
    }
    /** Called once, when this is chosen. Returns the effects. */
    roll() {
        return this.effects;
    }
    getText() {
        return [this.name, ...this.effects.map(effect => effect.getEffectText())];
    }
}

/** A chance of success that follows a skill of the leader, also while the player is still deciding. */
export function getSkillChance(baseChance, skill) {
    return new Variable({ name: "chance of success", startingValue: baseChance, modifiers: [new VariableModifier({ variable: skill, type: addition })] });
}

/** A choice with a chance of success. Without major effects, a major success or failure is the same as a normal one. */
export class ProbabilisticEventChoice extends EventChoice {
    constructor({ successChance, successEffects, failureEffects = [], majorSuccessEffects = null, majorFailureEffects = null, ...props }) {
        super(props);
        this.successChance = successChance; // A Variable
        this.successEffects = successEffects;
        this.failureEffects = failureEffects;
        this.majorSuccessEffects = majorSuccessEffects;
        this.majorFailureEffects = majorFailureEffects;
        this.lastRoll = null;
    }
    roll() {
        this.lastRoll = rollSuccess(this.successChance.currentValue);
        this.effects = {
            [majorSuccessText]: this.majorSuccessEffects || this.successEffects,
            [successText]: this.successEffects,
            [failureText]: this.failureEffects,
            [majorFailureText]: this.majorFailureEffects || this.failureEffects,
        }[this.lastRoll];
        return this.effects;
    }
    getText() {
        const getTexts = effects => effects.map(effect => effect.getEffectText());
        if (this.lastRoll !== null) {
            return [this.name, `Rolled ${this.lastRoll}`, ...(this.effects.length > 0 ? getTexts(this.effects) : ['No effect'])];
        }
        const chances = getProbabilities(this.successChance.currentValue);
        // Every result that the roll can give, as the player is told which one it was. Without effects of its own, a major one does the same as the plain one
        const describe = (result, chance, effects, sameAs) => {
            const start = `There is a ${percentagize(1 + chance)}% chance of ${result}`;
            if (effects === null) return [`${start}, which does the same as a ${sameAs}`];
            if (effects.length === 0) return [`${start}, which has no effect`];
            return [`${start}, which gives the following effects:`, ...getTexts(effects)];
        };
        return [
            this.name,
            ...describe(successText, chances.successText, this.successEffects),
            '', ...describe(majorSuccessText, chances.majorSuccessText, this.majorSuccessEffects, successText),
            '', ...describe(failureText, chances.failureText, this.failureEffects),
            '', ...describe(majorFailureText, chances.majorFailureText, this.majorFailureEffects, failureText),
        ];
    }
}
