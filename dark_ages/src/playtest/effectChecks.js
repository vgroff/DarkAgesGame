/**
 * Compares the effects of traits, research and events with what their text promises: the size, how long they last, and
 * whether everything is mentioned.
 */
import { Variable } from '../game_logic/UIUtils';
import { ActiveBonuses, BEFORE_MULTIPLIERS } from '../game_logic/settlement/bonus';
import { describeGrowth } from './changeChecks';
import { applyModifier, valueFromModifiers } from './gameObjects';
import { isClose } from './problem';
import { describeVariable } from './variablePaths';

const getCharacters = game => [...new Set([game.playerCharacter, ...game.settlements.map(settlement => settlement.leader)])];
const getEvents = game => [...new Set([...game.globalEvents, ...game.settlements.flatMap(settlement => settlement.settlementEvents)])];

/** The Variables of a settlement or character that bonuses and events add modifiers to. */
function getTargets(owner) {
    const buildings = owner.resourceBuildings || [];
    return [
        // The modifiers of army strength and bankruptcy are replaced along with the leader
        ...Object.entries(owner).filter(([key, value]) => value instanceof Variable && !['armyStrength', 'bankrupt'].includes(key)).map(([, value]) => value),
        ...Object.values(owner.popDemands || {}).map(({ idealAmount }) => idealAmount),
        ...buildings.flatMap(({ productivity, efficiency }) => [productivity, efficiency]),
        ...buildings.map(({ size }) => size.max).filter(max => max),
    ];
}

/** The number in a text such as "Decrease happiness by 5%" (-5) or "Happiness changed by -5%", and whether it is a percentage. */
function readPromise(text) {
    const match = text.match(/ by (-?[\d.]+)(%?)/);
    const sign = /Decrease [^.]* by /.test(text) ? -1 : 1;
    return match && { number: sign * Number(match[1]), isPercentage: match[2] === '%' };
}

/** The value just before and just after the modifier, in the order in which the Variable applies its modifiers. */
function valuesAround(variable, modifier) {
    let value = variable.baseValue;
    for (const other of variable.modifiers) {
        const next = applyModifier(other, value, variable.displayRound).result;
        if (other === modifier) return [value, next];
        value = next;
    }
    throw Error(`${modifier.name} is not a modifier of ${variable.name}`);
}

function readDuration(text) {
    const match = text.match(/for (?:up to|another) ([\d.]+) days/);
    return match ? Number(match[1]) : null;
}

/** Whether a bonus belongs to what the event does now. */
function hasEffect(event, bonus) {
    if (!event.isActive()) return false;
    return event.occurrence.effects.includes(bonus) || Boolean(event.appliedChoice) && event.appliedChoice.effects.includes(bonus);
}

/** Follows every bonus from the moment it starts, by wrapping activate() and deactivate() of the settlements and characters. */
export class EffectTracker {
    constructor(game, report) {
        this.game = game;
        this.report = report;
        this.watched = new Set(); // Settlements and characters
        this.effects = []; // { text, bonus, owner, variable, modifier, day, duration (null if unlimited), event }
        this.knownModifiers = new Map(); // Variable -> modifiers that were there the last time
        this.eventStarts = new Map(); // event -> { day, duration }, for events that are going on
        this.bans = new Map(); // event -> { day, until, text }
        this.attach();
        this._findNewModifiers(); // Those that are there from the start are fine
    }
    /** Again after a rebellion, which brings a new leader. */
    attach() {
        [...this.game.settlements, ...getCharacters(this.game)].filter(owner => !this.watched.has(owner)).forEach(owner => {
            this.watched.add(owner);
            const { activeBonuses } = owner;
            activeBonuses.activate = bonus => this._activate(owner, bonus);
            activeBonuses.deactivate = bonus => {
                ActiveBonuses.prototype.deactivate.call(activeBonuses, bonus);
                this.effects = this.effects.filter(effect => effect.duration !== null || effect.bonus !== bonus || effect.owner !== owner);
            };
        });
    }
    detach() {
        this.watched.forEach(({ activeBonuses }) => {
            delete activeBonuses.activate;
            delete activeBonuses.deactivate;
        });
        this.watched.clear();
    }

    _activate(owner, bonus) {
        const modifiersBefore = new Map(getTargets(owner).map(variable => [variable, variable.modifiers]));
        const population = owner.populationSizeInternal;
        const [populationBefore, growth] = population ? [population.baseValue, population.currentValue - population.baseValue] : [];
        // A change of size is for one building, by its id. For the others, the first of the kind has the kind as its id
        const buildingBefore = bonus.buildingName && owner.getBuildingById(bonus.buildingName);
        const sizeBefore = buildingBefore && buildingBefore.size.currentValue;

        ActiveBonuses.prototype.activate.call(owner.activeBonuses, bonus);

        const text = bonus.getEffectText();
        const added = getTargets(owner).flatMap(variable => variable.modifiers
            .filter(modifier => !(modifiersBefore.get(variable) || []).includes(modifier))
            .map(modifier => ({ variable, modifier })));
        const day = this.game.gameClock.currentValue;
        for (const { variable, modifier } of added) {
            this.effects.push({ text, bonus, owner, variable, modifier, day, duration: readDuration(text), event: null });
            this._checkSize(text, bonus, variable, modifier);
        }
        if (text.startsWith('Change population')) {
            this._compare(`population change by "${bonus.name}"`, population.baseValue - populationBefore, text, growth);
        } else if (text.startsWith('Change size')) {
            this._compare(`change of the size of the ${bonus.buildingName} by "${bonus.name}"`, buildingBefore.size.currentValue - sizeBefore, text);
        } else if (bonus.buildingName && !buildingBefore) {
            this.report({ check: 'effect', severity: 'text', about: `"${text}"`, actual: 'no effect, as there is no such building here', expected: 'an effect' });
        }
    }
    _compare(about, actual, text, growth = 0) {
        const expected = readPromise(text).number;
        if (!isClose(actual, expected, 1e-3, 5e-3)) {
            this.report({ check: 'effect size', severity: 'text', about, actual, expected, explanation: `It says "${text.trim()}".${describeGrowth(actual - expected, growth)}` });
        }
    }
    /**
     * What the modifier really does to the Variable (the value it trends to), compared with the text. An amount "before
     * multipliers" is compared with what it adds at its own place among the modifiers, which the multipliers then scale.
     */
    _checkSize(text, bonus, variable, modifier) {
        const promise = readPromise(text);
        if (!promise) return;
        const limits = [variable.min, variable.max].filter(limit => limit).map(limit => limit.currentValue);
        if (limits.includes(valueFromModifiers(variable))) return;
        const [without, withEffect] = text.includes(BEFORE_MULTIPLIERS) ? valuesAround(variable, modifier)
            : [valueFromModifiers(variable, modifier), valueFromModifiers(variable)];
        if (without === 0 || limits.includes(withEffect) || limits.includes(without)) return;
        const actual = promise.isPercentage ? (withEffect / without - 1) * 100 : withEffect - without;
        if (!isClose(actual, promise.number, 0.02, promise.isPercentage ? 0.5 : 0.01)) {
            this.report({
                check: 'effect size', severity: 'text', about: `effect of "${bonus.name}" on ${describeVariable(this.game, variable)}${promise.isPercentage ? ' in %' : ''}`,
                actual, expected: promise.number, explanation: `It says "${text.trim()}".`,
            });
        }
    }

    /** Call this after every action and day. */
    check() {
        this.attach();
        this._checkHiddenEffects();
        this._checkDurations();
        this._checkEvents();
    }
    /** Modifiers that weren't there the last time. */
    _findNewModifiers() {
        const found = [];
        const modifiersNow = new Map();
        for (const variable of [...this.watched].flatMap(getTargets)) {
            const known = this.knownModifiers.get(variable);
            modifiersNow.set(variable, new Set(variable.modifiers));
            if (known) variable.modifiers.filter(modifier => !known.has(modifier)).forEach(modifier => found.push({ variable, modifier }));
        }
        this.knownModifiers = modifiersNow;
        return found;
    }
    /** Changes to a settlement or character that no text mentions. */
    _checkHiddenEffects() {
        for (const { variable, modifier } of this._findNewModifiers()) {
            if (this.effects.some(effect => effect.modifier === modifier)) continue;
            const activeEvents = getEvents(this.game).filter(event => event.isActive());
            const eventTexts = activeEvents.map(event => event.getText().join(' ').toLowerCase());
            const words = variable.name.toLowerCase().split(' ').filter(word => word !== 'ideal');
            if (eventTexts.some(text => words.some(word => text.includes(word)))) continue;
            this.report({
                check: 'hidden effect', severity: 'text', about: describeVariable(this.game, variable), actual: `${modifier.type} of "${modifier.name}"`,
                expected: 'a text that mentions it', explanation: `Active events: ${activeEvents.map(({ name }) => name).join(', ') || 'none'}.`,
            });
        }
    }
    _checkDurations() {
        const day = this.game.gameClock.currentValue;
        const events = getEvents(this.game);
        this.effects = this.effects.filter(effect => {
            const { text, bonus, owner, variable, modifier, duration } = effect;
            const report = (actual, expected) => {
                this.report({ check: 'effect duration', severity: 'error', about: `"${bonus.name}" on ${describeVariable(this.game, variable)}`, actual, expected, explanation: `It says "${text.trim()}".` });
                return false;
            };
            if (!getTargets(owner).includes(variable)) return false; // A new leader brought new Variables
            const isThere = variable.modifiers.includes(modifier);
            if (duration === null) {
                if (!isThere) return report('gone', 'still there');
                if (effect.event && !hasEffect(effect.event, bonus)) return report('still there', `gone with the event "${effect.event.name}"`);
                effect.event = effect.event || events.find(event => hasEffect(event, bonus)) || null;
                return true;
            }
            const daysPassed = day - effect.day;
            const isOver = daysPassed >= duration;
            if (isThere === isOver) return report(`${isThere ? 'still there' : 'gone'} after ${daysPassed} days`, `${duration} days`);
            return !isOver;
        });
    }
    /** Events last as long as they say, and stay away as long as they say. */
    _checkEvents() {
        const day = this.game.gameClock.currentValue;
        for (const event of getEvents(this.game)) {
            const start = this.eventStarts.get(event);
            if (start && !(event.isActive() && event.lastTriggered === start.day)) {
                const daysPassed = event.lastEnded - start.day;
                if (daysPassed !== Math.ceil(start.duration)) {
                    this.report({ check: 'event duration', severity: 'text', about: event.name, actual: `${daysPassed} days`, expected: `${start.duration} days` });
                }
                this.eventStarts.delete(event);
            }
            if (!event.isActive()) continue;
            const ban = this.bans.get(event);
            if (ban && event.lastTriggered > ban.day && event.lastTriggered <= ban.until) {
                this.report({ check: 'event ban', severity: 'text', about: event.name, actual: `happening on day ${day}`, expected: `not before day ${ban.until}`, explanation: `It said "${ban.text}".` });
            }
            this.eventStarts.set(event, { day: event.lastTriggered, duration: event.eventDuration.currentValue });
            if (!event.appliedChoice) continue;
            const text = event.appliedChoice.effects.map(effect => effect.getEffectText()).find(text => text.includes('cannot fire'));
            if (text) this.bans.set(event, { day: event.lastTriggered, until: event.lastTriggered + readDuration(text), text });
        }
    }
}
