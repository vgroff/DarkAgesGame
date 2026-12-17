import { Logger } from "../logger";
import { rollSuccess, majorFailureText, majorSuccessText, successText, getProbabilities, defaultMajorModifier, failureText } from "../rolling";
import { SettlementBonus } from "../settlement/bonus";
import { Variable, VariableModifier, multiplication } from "../UIUtils";
import { percentagize, randomRange } from "../utils";

const forceLastCheckedDebug = false; // Force all events to fire on day 2 if this is set to true (besides Harvest and other manual overrides)
const forceFireEvents = false; // Force all events to fire no matter what eventShouldFire_() says
// Setting both of the above to true can make debugging events easier as it forces them all to fire on day 2

class Event {
    constructor(props) {
        this.name = props.name;
        this.timer = props.timer;
        this.checkEvery = Math.round(props.checkEvery);
        this.read = false;
        this.bannedUntil = -1e9;
        // Default false: event is subject to the event ban. Set to true on specific events
        // (e.g. HarvestEvent) that should always fire regardless of any active ban.
        this.excludeFromEventBan = false;
        if (this.checkEvery === undefined || !this.timer) {
            throw Error()
        }
        if (forceLastCheckedDebug) {
            this.lastChecked = Math.min(-1, -this.checkEvery);
        } else {
            this.lastChecked = Math.min(-1, Math.round((-this.checkEvery + 1)*(0.5+0.5*Math.random())));
        }
        this.eventDuration = props.eventDuration ? new Variable({startingValue: props.eventDuration}) : new Variable({startingValue: this.checkEvery});
        this.lastTriggered = null;
        this.lastEnded = null;
        this.forcePause = props.forcePause || false;
        this.pause = props.pause || false;
        this.timer.subscribe(() => {
            this.triggerChecks();
        });
        if (this.eventDuration) {
            this.eventDuration.subscribe(() => {
                this.triggerChecks();
            });
        }
        if (props.triggerChecks) {
            this.triggerChecks(); // Used if subclass (e.g. SettlementEvent) needs to triggerChecks separately
        }
    }
    setEventBan(banLength) { // Disables event for some amount of days
        if (this.timer.currentValue + banLength > this.bannedUntil) {
            this.bannedUntil = this.timer.currentValue + banLength;
        }
    }
    triggerChecks() {
        this.endIfShouldEnd();
        if (!this.isActive() && (this.lastChecked === null || (this.timer.currentValue - this.lastChecked) % Math.round(this.checkEvery) === 0)) {
            this.lastChecked = this.timer.currentValue;
            let notBanned = this.timer.currentValue > this.bannedUntil;
            if ((forceFireEvents || this.eventShouldFire()) && notBanned) {
                this.lastTriggered = this.timer.currentValue;
                Logger.info(`Event fired: ${this.name}`, { day: this.timer.currentValue, duration: this.eventDuration?.currentValue });
                this.fire();
                if (this.forcePause) {
                    this.timer.forceStopTimer("Event: " + this.name); // it's up to the subclasses to unpause
                } else if (this.pause) {
                    this.timer.stopTimer();
                }
                this.read = false;
            }
        }
    }
    endIfShouldEnd() {
        if (this.eventDuration && this.isActive() && this.daysLeft() <= 0) {
            Logger.debug(`Event ended: ${this.name}`, { day: this.timer.currentValue });
            this.lastEnded = this.timer.currentValue;
            this.end();
        }
    }
    isActive() {
        return this.lastTriggered !== null && (this.lastEnded === null || this.lastTriggered >= this.lastEnded);
    }
    daysLeft() {
        return this.eventDuration.currentValue - (this.timer.currentValue - this.lastTriggered);
    }        
    eventShouldFire() {
        throw Error("this is an abstract class, extend it")
    }
    fire() {
        throw Error("this is an abstract class, extend it")
    }
    end() {
        throw Error("this is an abstract class, extend it")
    }
    getText() {
        throw Error("this is an abstract class, extend it")
    }
    activatEventChoice(eventChoice) {
        throw Error("this is an abstract class, extend it")
    }
    deactivatEventChoice(eventChoice) {
        throw Error("this is an abstract class, extend it")
    }
}

class EventEffect {
    constructor(props) {
        this.name = props.name;
    }
    activate(event) {
        
    }
    deactivate(event) {
    }
    getEffectText() {
        throw Error("this is an abstract class, extend it")
    }
}

export class ChangeEventDuration extends EventEffect {
    constructor(props) {
        super({props, name: "Change Event duration"});
        this.amount = props.amount;
        this.modifier = new VariableModifier({startingValue: this.amount, type: multiplication});
    }
    activate(event) {
        event.eventDuration.addModifier(this.modifier);
    }
    deactivate(event) {
        console.log("deactive event effect");
        event.eventDuration.removeModifier(this.modifier);
    }
    getEffectText() {
        return `Change event duration by ${percentagize(this.amount)}%`
    }
}

export class TemporaryEventDisabled extends EventEffect {
    constructor(props) {
        super({props, name: "Disable event temporarily"});
        this.amount = props.amount;
    }
    activate(event) {
        event.setEventBan(this.amount);
    }
    deactivate(event) {
    }
    getEffectText() {
        return `This event cannot fire for another ${this.amount} days`
    }
}

export class EventChoice {
    constructor(props) {
        this.name = props.name;
        this.effects = props.effects;
    }
    getEffects() {
        return this.effects;
    }
    getText() {
        let text = [this.name];
        text = text.concat(this.effects.map(effect => effect.getEffectText()));
        return text;
    }
}

export class ProbabilisticEventChoice extends EventChoice {
    constructor(props) {
        super(props);
        this.successChance = props.successChance;
        this.majorModifier = props.majorModifier || defaultMajorModifier;
        this.majorSuccessEffects = props.majorSuccessEffects || null;
        this.successEffects = props.successEffects;
        this.failureEffects = props.failureEffects || null;
        this.majorFailureEffects = props.majorFailureEffects || null;
        this.didSucceed = null;
        this.lastRoll = null;
        if (this.successChance === undefined || this.successEffects === undefined) {    
            throw Error("undefined variables for event choice");
        }
    }
    getEffects() {
        // Only roll once, as this is called again to deactivate the effects when the event ends
        if (this.lastRoll === null) {
            this.lastRoll = rollSuccess(this.successChance.currentValue, this.majorModifier);
        }
        return this.effects.concat(this.getEffectsWithRoll(this.lastRoll));
    }
    getEffectsWithRoll(roll) {
        if (roll === majorSuccessText || roll === successText) {
            if (this.majorSuccessEffects && roll === majorSuccessText) {
                return this.majorSuccessEffects;
            } else {
                return this.successEffects || [];
            }
        } else if (roll === majorFailureText || roll === failureText) {
            if (this.majorFailureEffects && roll === majorFailureText) {
                return this.majorFailureEffects;
            } else {
                return this.failureEffects || [];
            }
        } else { throw Error(); }
    }
    getText() {
        let text = [this.name];
        if (this.effects.length) {
            text.push("Has the following effects:")
            text = text.concat(this.effects.map(effect => effect.getEffectText()));
        }
        let probs = getProbabilities(this.successChance.currentValue);
        if (this.lastRoll === null) {
            let majorSuccess = this.majorSuccessEffects !== null;
            let introText = `There is a ${percentagize(majorSuccess ? 1+probs.successText : 1+this.successChance.currentValue)}% of success`;
            if (this.successEffects.length > 0) {
                introText += ' which gives the following effects:'
            }
            text.push(introText)
            text = text.concat(this.successEffects.map(effect => effect.getEffectText()));
            if (majorSuccess) {
                text.push(``)
                text.push(`There is also a ${percentagize(1+probs.majorSuccessText)}% chance of major success, which gives the following effects:`)
                if (this.majorSuccessEffects.length === 0) {
                    text.push('No effect');
                }
                text = text.concat(this.majorSuccessEffects.map(effect => effect.getEffectText()));               
            }
            let majorFail = this.majorFailureEffects !== null;
            if (this.failureEffects !== null) {
                text.push(``)
                text.push(`On failure, the following effects will trigger:`)
                text = text.concat(this.failureEffects.map(effect => effect.getEffectText()));
            }
            if (majorFail) {
                text.push(``)
                text.push(`There is also a ${percentagize(1+probs.majorFailureText)}% chance of major failure, which gives the following effects:`)
                if (this.majorFailureEffects.length === 0) {
                    text.push('No effect');
                }
                text = text.concat(this.majorFailureEffects.map(effect => effect.getEffectText()));               
            }
        } else {
            text.push(`Rolled ${this.lastRoll}`);
            text = text.concat(this.getEffectsWithRoll(this.lastRoll).map(effect => effect.getEffectText()));
        }
        return text;
    }
}

export class SettlementEvent extends Event {
    constructor(props) {
        super(props);
        this.settlements = props.settlements;
        this.lastBonuses = null;
        this.choiceApplied = false;
        this.appliedChoice = null;
        this.singleSettlement = props.singleSettlement;
        if (this.singleSettlement === undefined) {  
            this.singleSettlement = true;
        }
        if (this.singleSettlement && this.settlements.length !== 1) {
            throw Error("this is a single-settlement event")
        }
    }
    eventShouldFire() {
        return this.eventShouldFire_(this.timer.currentValue, this.settlements);
    }
    fire() {
        if (this.fire_) {
            return this.fire_(this.timer.currentValue, this.settlements);
        } else {
            let bonuses = this.getBonuses(this.timer.currentValue, this.settlements);
            this.deactivateBonusesAndEventEffects();
            this.choiceApplied = false;
            this.appliedChoice = null;
            bonuses.forEach( bonus => {
                bonus.setOrigin("Event:" + this.name);
                this.settlements.forEach( settlement => {
                    settlement.activateBonus(bonus);
                });
            });
            this.lastBonuses = bonuses;
        }
    }
    deactivateBonusesAndEventEffects() {
        if (this.lastBonuses) {
            this.lastBonuses.forEach( bonus => {
                this.settlements.forEach( settlement => {
                    settlement.deactivateBonus(bonus);
                });
            });
        }     
        if (this.appliedChoice) {
            this.appliedChoice.getEffects().forEach(effect => {
                this.deactivateEventEffect(effect);
            });
        }
    }
    getBonuses() {
        throw Error("this is an abstract class, extend it"); 
    }
    getEventChoices() {
        throw Error("this is an abstract class, extend it"); 
    }
    applyChoice(eventChoice) {
        if (this.choiceApplied) {
            throw Error("shouldn't apply choice twice");
        }
        this.choiceApplied = true;
        Logger.info(`Event choice applied: ${this.name} → "${eventChoice.name}"`, { day: this.timer.currentValue });
        eventChoice.getEffects().forEach(effect => {
            this.activateEventEffect(effect);
        });
        this.appliedChoice = eventChoice;
        if (this.forcePause) {
            this.timer.unforceStopTimer("Event: " + this.name);
        }
    }
    activateEventEffect(eventEffect) {
        if (eventEffect instanceof EventEffect) {
            eventEffect.activate(this);
        } else if (eventEffect instanceof SettlementBonus) {
            this.settlements.forEach(settlement => settlement.activateBonus(eventEffect));
        } else {
            throw Error("what")
        }
    }
    deactivateEventEffect(eventEffect) {
        if (eventEffect instanceof EventEffect) {
            eventEffect.deactivate(this);
        } else if (eventEffect instanceof SettlementBonus) {
            this.settlements.forEach(settlement => settlement.deactivateBonus(eventEffect));
        } else {
            throw Error("what")
        }
    }
    end() {
        if (this.end_) {
            return this.end_(this.timer.currentValue, this.settlements);
        } else {
            this.deactivateBonusesAndEventEffects();
            this.lastBonuses = null;
            this.choiceApplied = false;
            this.appliedChoice = null;
        }
    }
    getText() {
        let text = [`Event ${this.name} will last for ${this.eventDuration ? this.eventDuration.currentValue : 0} days and has following effects:`];
        text = text.concat(this.lastBonuses ? this.lastBonuses.map(bonus => bonus.getEffectText()) : [''])
        if (this.bonusFlavourText) {
            text = [this.bonusFlavourText].concat(text);
        }
        return text;
    }
}

export class RegularSettlementEvent extends SettlementEvent {
    constructor(props) {
        let variance = props.variance || 0;
        super({checkEvery: props.checkEveryAvg * randomRange(1-variance, 1+variance), ...props});
        this.checkEveryAvg = props.checkEveryAvg;
        this.variance = props.variance || 0;
    }
    eventShouldFire() {
        let eventShouldFire = this.eventShouldFire_();
        this.checkEvery = this.checkEveryAvg * randomRange(1-this.variance, 1+this.variance);
        return eventShouldFire;
    }
}
