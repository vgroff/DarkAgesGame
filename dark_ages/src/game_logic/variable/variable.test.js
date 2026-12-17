/**
 * variable.test.js
 *
 * Unit tests for the core reactive state system:
 *   Variable, VariableModifier, UnaryModifier, Cumulator, TrendingVariable,
 *   AggregatorModifier, ListAggModifier, SumAggModifier.
 *
 * Covers all files in src/game_logic/variable/:
 *   variable.js, modifier.js, cumulator.js, trendingVariable.js,
 *   aggregator.js, listAggModifier.js, sumAgg.js
 *
 * Run via (from dark_ages/):
 *   PATH="/home/vincent/.nvm/versions/node/v20.10.0/bin:$PATH" npm test -- \
 *     --testPathPattern="variable/variable" --watchAll=false --no-coverage
 */

import { Variable } from './variable';
import {
    VariableModifier, UnaryModifier,
    addition, subtraction, multiplication, division,
    exponentiation, min, max, minBase, roundTo, castInt,
    scaledAddition, scaledMultiplication, invLogit,
    priority as priorityMap,
} from './modifier';
import { Cumulator } from './cumulator';
import { TrendingVariable } from './trendingVariable';
import { AggregatorModifier } from './aggregator';
import { ListAggModifier } from './listAggModifier';
import { SumAggModifier } from './sumAgg';

// jsdom stubs required by variable.js (uses window.URL)
global.URL.createObjectURL = jest.fn(() => 'blob:mock');
global.URL.revokeObjectURL = jest.fn();

beforeAll(() => { jest.useFakeTimers(); });
afterAll(() => { jest.useRealTimers(); });

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Create a simple Variable with a given starting value. */
function v(startingValue, name = 'test') {
    return new Variable({ name, startingValue });
}

/** Create a VariableModifier wrapping a plain Variable. */
function mod(startingValue, type, extra = {}) {
    return new VariableModifier({ startingValue, type, ...extra });
}

// ─── Variable: basic behaviour ────────────────────────────────────────────────

describe('Variable — basic behaviour', () => {
    test('currentValue equals startingValue after construction', () => {
        const x = v(7);
        expect(x.currentValue).toBe(7);
    });

    test('baseValue equals startingValue after construction', () => {
        const x = v(7);
        expect(x.baseValue).toBe(7);
    });

    test('setNewBaseValue updates baseValue and currentValue', () => {
        const x = v(5);
        x.setNewBaseValue(10, 'test update');
        expect(x.baseValue).toBe(10);
        expect(x.currentValue).toBe(10);
    });

    test('setNewBaseValue throws when explanations is undefined', () => {
        const x = v(5);
        expect(() => x.setNewBaseValue(10, undefined)).toThrow('Need explanation');
    });

    test('setNewBaseValue clamps to max when max is set', () => {
        const maxVar = v(8, 'max');
        const x = new Variable({ name: 'clamped', startingValue: 5, max: maxVar });
        x.setNewBaseValue(20, 'over max');
        expect(x.currentValue).toBeLessThanOrEqual(8);
    });

    test('setNewBaseValue clamps to min when min is set', () => {
        const minVar = v(3, 'min');
        const x = new Variable({ name: 'clamped', startingValue: 5, min: minVar });
        x.setNewBaseValue(1, 'under min');
        expect(x.currentValue).toBeGreaterThanOrEqual(3);
    });

    test('recalculate does not call subscribers when change is below epsilon', () => {
        const x = v(1);
        const cb = jest.fn();
        x.subscribe(cb, 0);
        // Force a tiny change that is below the epsilon threshold
        x.baseValue = 1 + 1e-10;
        x.recalculate('tiny change');
        // cb should NOT have been called (change is below epsilon)
        expect(cb).not.toHaveBeenCalled();
    });

    test('recalculate calls subscribers when change is significant', () => {
        const x = v(1);
        const cb = jest.fn();
        x.subscribe(cb, 0);
        x.setNewBaseValue(2, 'big change');
        expect(cb).toHaveBeenCalled();
    });

    test('depth guard prevents infinite recursion', () => {
        // A → B → A circular chain should not stack-overflow
        const a = v(1, 'a');
        const b = v(1, 'b');
        // Subscribe a to b and b to a
        a.subscribe(() => b.recalculate('from a'), 0);
        b.subscribe(() => a.recalculate('from b'), 0);
        // Triggering should not throw
        expect(() => a.setNewBaseValue(2, 'trigger')).not.toThrow();
    });
});

// ─── Variable: subscribe / unsubscribe ────────────────────────────────────────

describe('Variable — subscribe / unsubscribe', () => {
    test('subscribe returns a subscription object', () => {
        const x = v(1);
        const sub = x.subscribe(() => {}, 0);
        expect(sub).toBeDefined();
        expect(typeof sub.callback).toBe('function');
    });

    test('unsubscribe by subscription object stops callbacks', () => {
        const x = v(1);
        const cb = jest.fn();
        const sub = x.subscribe(cb, 0);
        x.unsubscribe(sub);
        x.setNewBaseValue(2, 'after unsub');
        expect(cb).not.toHaveBeenCalled();
    });

    test('unsubscribe by callback function stops callbacks', () => {
        const x = v(1);
        const cb = jest.fn();
        x.subscribe(cb, 0);
        x.unsubscribe(cb);
        x.setNewBaseValue(2, 'after unsub');
        expect(cb).not.toHaveBeenCalled();
    });

    test('callSubscribers removes subscriptions that return false', () => {
        const x = v(1);
        let callCount = 0;
        x.subscribe(() => {
            callCount++;
            return false; // self-remove
        }, 0);
        x.setNewBaseValue(2, 'trigger');
        x.setNewBaseValue(3, 'trigger again');
        // Should only have been called once (removed after first call)
        expect(callCount).toBe(1);
    });

    test('subscriptions are sorted by priority (higher priority called first)', () => {
        const x = v(1);
        const order = [];
        x.subscribe(() => order.push('low'), 1);
        x.subscribe(() => order.push('high'), 10);
        x.setNewBaseValue(2, 'trigger');
        expect(order[0]).toBe('high');
        expect(order[1]).toBe('low');
    });
});

// ─── Variable: addModifier / removeModifier ───────────────────────────────────

describe('Variable — addModifier / removeModifier', () => {
    test('addModifier throws when argument is not an AbstractModifier', () => {
        const x = v(1);
        expect(() => x.addModifier({})).toThrow();
    });

    test('removeModifier throws when modifier is not present', () => {
        const x = v(1);
        const m = mod(5, addition);
        expect(() => x.removeModifier(m)).toThrow();
    });

    test('removeModifier removes the modifier and recalculates', () => {
        const x = v(10);
        const m = mod(5, addition);
        x.addModifier(m);
        expect(x.currentValue).toBeCloseTo(15);
        x.removeModifier(m);
        expect(x.currentValue).toBeCloseTo(10);
    });

    test('modifier subscription is cleaned up after removeModifier', () => {
        const x = v(10);
        const inner = v(5, 'inner');
        const m = new VariableModifier({ variable: inner, type: addition });
        x.addModifier(m);
        x.removeModifier(m);
        expect(inner.subscriptions).toHaveLength(0);
        expect(m.subscriptions).toHaveLength(0);
        // Changing inner should no longer affect x
        inner.setNewBaseValue(99, 'change after remove');
        expect(x.currentValue).toBeCloseTo(10);
    });
});

// ─── VariableModifier: all types ──────────────────────────────────────────────

describe('VariableModifier — all modifier types', () => {
    test('addition: result = value + modifierValue', () => {
        const x = v(10);
        x.addModifier(mod(5, addition));
        expect(x.currentValue).toBeCloseTo(15);
    });

    test('subtraction: result = value - modifierValue', () => {
        const x = v(10);
        x.addModifier(mod(3, subtraction));
        expect(x.currentValue).toBeCloseTo(7);
    });

    test('multiplication: result = value × modifierValue', () => {
        const x = v(10);
        x.addModifier(mod(2, multiplication));
        expect(x.currentValue).toBeCloseTo(20);
    });

    test('division: result = value / modifierValue', () => {
        const x = v(10);
        x.addModifier(mod(4, division));
        expect(x.currentValue).toBeCloseTo(2.5);
    });

    test('division throws when modifier value is 0', () => {
        // modify() throws directly when the modifier variable is 0.
        // We test this by calling modify() directly rather than via addModifier,
        // because addModifier triggers recalculate which would propagate the throw
        // in a way that's hard to catch cleanly.
        const m = new VariableModifier({ startingValue: 0, type: division });
        expect(() => m.modify(10)).toThrow('dividing by zero');
    });

    test('exponentiation: result = value ^ modifierValue', () => {
        const x = v(2);
        x.addModifier(mod(3, exponentiation));
        expect(x.currentValue).toBeCloseTo(8);
    });

    test('min: result = Math.min(value, modifierValue)', () => {
        const x = v(10);
        x.addModifier(mod(6, min));
        expect(x.currentValue).toBeCloseTo(6);
    });

    test('min: no effect when value is already below modifierValue', () => {
        const x = v(4);
        x.addModifier(mod(6, min));
        expect(x.currentValue).toBeCloseTo(4);
    });

    test('max: result = Math.max(value, modifierValue)', () => {
        const x = v(3);
        x.addModifier(mod(8, max));
        expect(x.currentValue).toBeCloseTo(8);
    });

    test('max: no effect when value is already above modifierValue', () => {
        const x = v(10);
        x.addModifier(mod(6, max));
        expect(x.currentValue).toBeCloseTo(10);
    });

    test('minBase: uses baseValue not currentValue', () => {
        const inner = v(5, 'inner');
        // Set currentValue to something different from baseValue by adding a modifier
        inner.addModifier(mod(3, addition)); // currentValue = 8, baseValue = 5
        const x = v(10);
        const m = new VariableModifier({ variable: inner, type: minBase });
        x.addModifier(m);
        // minBase uses inner.baseValue = 5, not currentValue = 8
        expect(x.currentValue).toBeCloseTo(5);
    });

    test('roundTo: rounds to specified decimal places', () => {
        const x = v(3.14159);
        x.addModifier(mod(2, roundTo));
        expect(x.currentValue).toBeCloseTo(3.14);
    });

    test('scaledAddition: applies scale formula', () => {
        // scaledAddition: result = value + bias + scale * x^exponent
        // With scale=2, bias=0, exponent=1, offset=null: result = value + 2*x
        const x = v(10);
        const m = new VariableModifier({
            startingValue: 3, type: scaledAddition,
            scale: 2, bias: 0, exponent: 1,
        });
        x.addModifier(m);
        // scaleValue(3) = 0 + 2 * 3^1 = 6; result = 10 + 6 = 16
        expect(x.currentValue).toBeCloseTo(16);
    });

    test('scaledMultiplication: applies scale formula', () => {
        const x = v(10);
        const m = new VariableModifier({
            startingValue: 2, type: scaledMultiplication,
            scale: 1, bias: 1, exponent: 1,
        });
        x.addModifier(m);
        // scaleValue(2) = 1 + 1 * 2^1 = 3; result = 10 * 3 = 30
        expect(x.currentValue).toBeCloseTo(30);
    });

    test('invLogit: at midpoint=0.5, value=0.5 returns 0.5', () => {
        // invLogit with midpoint=0.5 and value=0.5 should return 0.5 (by symmetry)
        const x = v(0.5);
        const m = new VariableModifier({
            startingValue: 0.5, type: invLogit,
            invLogitSpeed: 3, scale: 1, bias: 0,
        });
        x.addModifier(m);
        expect(x.currentValue).toBeCloseTo(0.5, 1);
    });

    test('invLogit: value=0 returns 0', () => {
        const x = v(0);
        const m = new VariableModifier({
            startingValue: 0.5, type: invLogit,
            invLogitSpeed: 3, scale: 1, bias: 0,
        });
        x.addModifier(m);
        expect(x.currentValue).toBeCloseTo(0);
    });

    test('invLogit: value=1 returns 1 (before scaleValue)', () => {
        const x = v(1);
        const m = new VariableModifier({
            startingValue: 0.5, type: invLogit,
            invLogitSpeed: 3, scale: 1, bias: 0,
        });
        x.addModifier(m);
        expect(x.currentValue).toBeCloseTo(1);
    });
});

// ─── VariableModifier: priority ───────────────────────────────────────────────

describe('VariableModifier — priority ordering', () => {
    test('addition (priority 1) applied before multiplication (priority 3)', () => {
        // base=10, +5 (addition, p=1), ×2 (multiplication, p=3)
        // Expected: (10 + 5) × 2 = 30
        const x = v(10);
        x.addModifier(mod(2, multiplication));
        x.addModifier(mod(5, addition));
        expect(x.currentValue).toBeCloseTo(30);
    });

    test('customPriority overrides default priority', () => {
        // base=10, +5 with customPriority=10 (applied after ×2 at p=3)
        // Expected: 10 × 2 + 5 = 25
        const x = v(10);
        x.addModifier(mod(2, multiplication));
        x.addModifier(new VariableModifier({ startingValue: 5, type: addition, customPriority: 10 }));
        expect(x.currentValue).toBeCloseTo(25);
    });
});

// ─── VariableModifier: reactive updates ───────────────────────────────────────

describe('VariableModifier — reactive updates', () => {
    test('changing modifier variable updates parent Variable', () => {
        const inner = v(5, 'inner');
        const x = v(10);
        x.addModifier(new VariableModifier({ variable: inner, type: addition }));
        expect(x.currentValue).toBeCloseTo(15);
        inner.setNewBaseValue(10, 'update inner');
        expect(x.currentValue).toBeCloseTo(20);
    });
});

// ─── UnaryModifier ────────────────────────────────────────────────────────────

describe('UnaryModifier — castInt', () => {
    test('castInt truncates decimal values', () => {
        const m = new UnaryModifier({ type: castInt, customPriority: 10 });
        expect(m.modify(3.9).result).toBe(3);
    });

    test('castInt on negative value truncates toward zero', () => {
        const m = new UnaryModifier({ type: castInt, customPriority: 10 });
        expect(m.modify(-3.9).result).toBe(-3);
    });

    test('UnaryModifier throws when customPriority is missing', () => {
        expect(() => new UnaryModifier({ type: castInt })).toThrow();
    });
});

// ─── Cumulator ────────────────────────────────────────────────────────────────

describe('Cumulator', () => {
    function makeTimer() {
        return new Variable({ name: 'timer', startingValue: 0 });
    }

    test('Cumulator requires a timer', () => {
        expect(() => new Cumulator({ name: 'c', startingValue: 0 })).toThrow();
    });

    test('aggregate() banks currentValue into baseValue', () => {
        const timer = makeTimer();
        const supply = new VariableModifier({ startingValue: 5, type: addition });
        const c = new Cumulator({
            name: 'food', startingValue: 10, timer,
            modifiers: [supply],
        });
        // Before aggregate: baseValue=10, currentValue=15
        expect(c.baseValue).toBeCloseTo(10);
        expect(c.currentValue).toBeCloseTo(15);
        // Trigger aggregate via timer tick
        timer.setNewBaseValue(1, 'tick');
        // After aggregate: baseValue=15 (banked), currentValue=20 (15+5)
        expect(c.baseValue).toBeCloseTo(15);
    });

    test('expectedChange = currentValue - baseValue', () => {
        const timer = makeTimer();
        const supply = new VariableModifier({ startingValue: 3, type: addition });
        const c = new Cumulator({ name: 'c', startingValue: 10, timer, modifiers: [supply] });
        // recalculateLastChange() is the method that computes expectedChange.
        // The self-subscription fires only when currentValue changes (epsilon guard).
        // Since the value hasn't changed since construction, call it directly.
        c.recalculateLastChange();
        expect(c.expectedChange).toBeCloseTo(3);
    });

    test('excessAmount is 0 when no max is set', () => {
        const timer = makeTimer();
        const supply = new VariableModifier({ startingValue: 100, type: addition });
        const c = new Cumulator({ name: 'c', startingValue: 0, timer, modifiers: [supply] });
        // aggregate() is called on timer tick; excessAmount is computed there
        c.aggregate();
        expect(c.excessAmount).toBe(0);
    });

    test('excessAmount is 0 when storage is not full', () => {
        // excessAmount is computed in aggregate() by applying all modifiers to baseValue
        // without the min/max clamp, then comparing to max.
        // When uncapped value <= max, excessAmount = 0.
        const timer = makeTimer();
        const maxVar = v(20, 'max');
        const supply = new VariableModifier({ startingValue: 3, type: addition });
        const c = new Cumulator({ name: 'c', startingValue: 0, timer, max: maxVar, modifiers: [supply] });
        // baseValue=0, supply=+3, uncapped=3, max=20 → no overflow
        c.aggregate();
        expect(c.excessAmount).toBe(0);
    });

    test('excessAmount is positive when production exceeds storage capacity', () => {
        // The key regression test: excessAmount must be non-zero when production overflows storage,
        // even when currentValue is already clamped to max (which was the old bug — using
        // expectedChange = currentValue - baseValue gave 0 because currentValue was already clamped).
        // Fix: aggregate() now applies modifiers directly to baseValue without clamping.
        const timer = makeTimer();
        const maxVar = v(5, 'max');
        const supply = new VariableModifier({ startingValue: 3, type: addition });
        // baseValue=3, supply=+3 → uncapped=6, max=5 → excessAmount=1
        // With the old bug: currentValue was clamped to 5, so expectedChange = 5-3 = 2,
        // uncapped = 3+2 = 5 = max, giving excessAmount=0 (wrong).
        const c = new Cumulator({ name: 'c', startingValue: 3, timer, max: maxVar, modifiers: [supply] });
        c.aggregate();
        expect(c.excessAmount).toBeCloseTo(1, 5);
    });

    test('valueAtTurnStart is updated on each tick', () => {
        const timer = makeTimer();
        const supply = new VariableModifier({ startingValue: 5, type: addition });
        const c = new Cumulator({ name: 'c', startingValue: 10, timer, modifiers: [supply] });
        timer.setNewBaseValue(1, 'tick');
        // After tick, valueAtTurnStart should equal the value at the start of that tick
        expect(c.valueAtTurnStart).toBeCloseTo(15);
    });
});

// ─── TrendingVariable ─────────────────────────────────────────────────────────

describe('TrendingVariable', () => {
    function makeTimer() {
        return new Variable({ name: 'timer', startingValue: 0 });
    }

    test('TrendingVariable requires a timer', () => {
        expect(() => new TrendingVariable({
            name: 't', startingValue: 0.5,
            trendingRoundTo: 3, trendingSpeed: 0.1, smallestTrend: 0.001,
        })).toThrow();
    });

    test('TrendingVariable requires trendingRoundTo', () => {
        const timer = makeTimer();
        expect(() => new TrendingVariable({
            name: 't', startingValue: 0.5, timer,
            trendingSpeed: 0.1, smallestTrend: 0.001,
        })).toThrow();
    });

    test('TrendingVariable requires smallestTrend', () => {
        const timer = makeTimer();
        expect(() => new TrendingVariable({
            name: 't', startingValue: 0.5, timer,
            trendingRoundTo: 3, trendingSpeed: 0.1,
        })).toThrow();
    });

    test('trends toward target at trendingUpSpeed when increasing', () => {
        const timer = makeTimer();
        const tv = new TrendingVariable({
            name: 'happiness', startingValue: 0.8,
            timer, trendingRoundTo: 3,
            trendingUpSpeed: 0.1, trendingDownSpeed: 0.2,
            smallestTrend: 0.001,
        });
        // Start at 0.4 (below target 0.8)
        tv.trendingValueAtTurnStart = 0.4;
        tv.currentValue = 0.4;
        tv.recalculate('test');
        // After one step: 0.1 * 0.8 + 0.9 * 0.4 = 0.08 + 0.36 = 0.44
        expect(tv.currentValue).toBeGreaterThan(0.4);
        expect(tv.currentValue).toBeLessThan(0.8);
    });

    test('trends toward target at trendingDownSpeed when decreasing', () => {
        const timer = makeTimer();
        const tv = new TrendingVariable({
            name: 'health', startingValue: 0.3,
            timer, trendingRoundTo: 3,
            trendingUpSpeed: 0.1, trendingDownSpeed: 0.2,
            smallestTrend: 0.001,
        });
        // Start at 0.7 (above target 0.3)
        tv.trendingValueAtTurnStart = 0.7;
        tv.currentValue = 0.7;
        tv.recalculate('test');
        // After one step: 0.2 * 0.3 + 0.8 * 0.7 = 0.06 + 0.56 = 0.62
        expect(tv.currentValue).toBeLessThan(0.7);
        expect(tv.currentValue).toBeGreaterThan(0.3);
    });

    test('snaps to target when within smallestTrend', () => {
        const timer = makeTimer();
        const tv = new TrendingVariable({
            name: 'h', startingValue: 0.5,
            timer, trendingRoundTo: 3,
            trendingSpeed: 0.5, smallestTrend: 0.01,
        });
        // Set trendingValueAtTurnStart very close to target
        tv.trendingValueAtTurnStart = 0.499;
        tv.currentValue = 0.499;
        tv.recalculate('test');
        // Should snap to 0.5 (within smallestTrend=0.01)
        expect(tv.currentValue).toBeCloseTo(0.5, 2);
    });

    test('forceResetTrend snaps trendingValueAtTurnStart to current target', () => {
        const timer = makeTimer();
        const tv = new TrendingVariable({
            name: 'h', startingValue: 0.8,
            timer, trendingRoundTo: 3,
            trendingSpeed: 0.1, smallestTrend: 0.001,
        });
        tv.trendingValueAtTurnStart = 0.2;
        tv.currentValue = 0.2;
        tv.forceResetTrend();
        // After forceResetTrend, trendingValueAtTurnStart should equal the target (0.8)
        expect(tv.trendingValueAtTurnStart).toBeCloseTo(0.8, 2);
    });

    test('trendingChange is positive when trending up', () => {
        const timer = makeTimer();
        const tv = new TrendingVariable({
            name: 'h', startingValue: 0.8,
            timer, trendingRoundTo: 3,
            trendingUpSpeed: 0.1, trendingDownSpeed: 0.2,
            smallestTrend: 0.001,
        });
        tv.trendingValueAtTurnStart = 0.4;
        tv.currentValue = 0.4;
        tv.recalculate('test');
        expect(tv.trendingChange).toBeGreaterThan(0);
    });

    test('trendingChange is negative when trending down', () => {
        const timer = makeTimer();
        const tv = new TrendingVariable({
            name: 'h', startingValue: 0.3,
            timer, trendingRoundTo: 3,
            trendingUpSpeed: 0.1, trendingDownSpeed: 0.2,
            smallestTrend: 0.001,
        });
        tv.trendingValueAtTurnStart = 0.7;
        tv.currentValue = 0.7;
        tv.recalculate('test');
        expect(tv.trendingChange).toBeLessThan(0);
    });

    test('storeCurrentValue updates trendingValueAtTurnStart', () => {
        const timer = makeTimer();
        const tv = new TrendingVariable({
            name: 'h', startingValue: 0.5,
            timer, trendingRoundTo: 3,
            trendingSpeed: 0.1, smallestTrend: 0.001,
        });
        tv.currentValue = 0.65;
        tv.storeCurrentValue();
        expect(tv.trendingValueAtTurnStart).toBeCloseTo(0.65, 2);
    });
});

// ─── SumAggModifier ───────────────────────────────────────────────────────────

describe('SumAggModifier', () => {
    test('sums variables accessed via key path', () => {
        const a = v(3, 'a');
        const b = v(7, 'b');
        const container = { items: [{ val: a }, { val: b }] };
        const target = v(0, 'total');
        const sumMod = new SumAggModifier({
            aggregate: container,
            keys: [['items'], ['val']],
            type: addition,
        });
        target.addModifier(sumMod);
        expect(target.currentValue).toBeCloseTo(10);
    });

    test('handles empty list (sum = 0)', () => {
        const container = { items: [] };
        const target = v(5, 'total');
        const sumMod = new SumAggModifier({
            aggregate: container,
            keys: [['items'], ['val']],
            type: addition,
        });
        target.addModifier(sumMod);
        // With no items, sum = 0, so target stays at 5
        expect(target.currentValue).toBeCloseTo(5);
    });

    test('updates when a source variable changes', () => {
        const a = v(3, 'a');
        const b = v(7, 'b');
        const container = { items: [{ val: a }, { val: b }] };
        const target = v(0, 'total');
        const sumMod = new SumAggModifier({
            aggregate: container,
            keys: [['items'], ['val']],
            type: addition,
        });
        target.addModifier(sumMod);
        expect(target.currentValue).toBeCloseTo(10);
        a.setNewBaseValue(10, 'update a');
        expect(target.currentValue).toBeCloseTo(17);
    });
});

// ─── Variable: min/max bounds react to changes ────────────────────────────────

describe('Variable — min/max bounds react to changes', () => {
    test('currentValue is clamped to max at construction', () => {
        const maxVar = v(5, 'max');
        const x = new Variable({ name: 'x', startingValue: 10, max: maxVar });
        // startingValue 10 exceeds max 5, so currentValue should be clamped to 5
        expect(x.currentValue).toBeCloseTo(5);
    });

    test('currentValue is clamped to min at construction', () => {
        const minVar = v(8, 'min');
        const x = new Variable({ name: 'x', startingValue: 3, min: minVar });
        // startingValue 3 is below min 8, so currentValue should be clamped to 8
        expect(x.currentValue).toBeCloseTo(8);
    });

    test('lowering max clamps currentValue further', () => {
        const maxVar = v(20, 'max');
        const x = new Variable({ name: 'x', startingValue: 10, max: maxVar });
        expect(x.currentValue).toBeCloseTo(10);
        // Lower the max below current value
        maxVar.setNewBaseValue(5, 'lower max');
        // currentValue should now be clamped to 5
        expect(x.currentValue).toBeCloseTo(5);
    });

    test('raising min clamps currentValue upward', () => {
        const minVar = v(2, 'min');
        const x = new Variable({ name: 'x', startingValue: 5, min: minVar });
        expect(x.currentValue).toBeCloseTo(5);
        // Raise the min above current value
        minVar.setNewBaseValue(8, 'raise min');
        // currentValue should now be clamped to 8
        expect(x.currentValue).toBeCloseTo(8);
    });
});

// ─── AggregatorModifier ───────────────────────────────────────────────────────

describe('AggregatorModifier', () => {
    test('throws when aggregatorCallback, aggregatorList, or keys are missing', () => {
        expect(() => new AggregatorModifier({
            type: addition,
            startingValue: 0,
            // missing aggregatorCallback, aggregatorList, keys
        })).toThrow();
    });

    test('throws when both aggregatorList and aggregate are provided', () => {
        expect(() => new AggregatorModifier({
            type: addition,
            startingValue: 0,
            aggregatorList: [{}],
            aggregate: {},
            keys: [],
            aggregatorCallback: () => ({ value: 0, explanation: 'test' }),
        })).toThrow('Cant have both');
    });

    test('aggregate() calls aggregatorCallback and sets value on internal variable', () => {
        const a = v(3, 'a');
        const b = v(7, 'b');
        // AggregatorModifier with per-item key arrays (one per item in aggregatorList)
        const aggMod = new AggregatorModifier({
            type: addition,
            startingValue: 0,
            aggregatorList: [{ val: a }, { val: b }],
            keys: [[['val']], [['val']]],
            aggregatorCallback: (variable, variables) => ({
                value: variables.reduce((sum, vr) => sum + vr.currentValue, 0),
                explanation: 'sum',
            }),
        });
        // The internal variable should hold the sum (3 + 7 = 10)
        expect(aggMod.variable.currentValue).toBeCloseTo(10);
    });

    test('aggregate() updates when a source variable changes', () => {
        const a = v(3, 'a');
        const b = v(7, 'b');
        const aggMod = new AggregatorModifier({
            type: addition,
            startingValue: 0,
            aggregatorList: [{ val: a }, { val: b }],
            keys: [[['val']], [['val']]],
            aggregatorCallback: (variable, variables) => ({
                value: variables.reduce((sum, vr) => sum + vr.currentValue, 0),
                explanation: 'sum',
            }),
        });
        expect(aggMod.variable.currentValue).toBeCloseTo(10);
        a.setNewBaseValue(10, 'update a');
        expect(aggMod.variable.currentValue).toBeCloseTo(17);
    });

    test('aggregate() with modifiers result calls setModifiers on variable', () => {
        const a = v(4, 'a');
        const aggMod = new AggregatorModifier({
            type: addition,
            startingValue: 0,
            aggregatorList: [{ val: a }],
            keys: [[['val']]],
            aggregatorCallback: (variable, variables) => ({
                modifiers: variables.map(vr => new VariableModifier({ variable: vr, type: addition })),
            }),
        });
        // The variable should have the modifier applied (0 + 4 = 4)
        expect(aggMod.variable.currentValue).toBeCloseTo(4);
    });
});

// ─── ListAggModifier ──────────────────────────────────────────────────────────

describe('ListAggModifier', () => {
    test('throws when keys length is not exactly 2', () => {
        expect(() => new ListAggModifier({
            type: addition,
            startingValue: 0,
            aggregate: { items: [] },
            keys: [['items']],  // only 1 key, should be 2
            aggregatorCallback: () => ({ value: 0, explanation: 'test' }),
        })).toThrow();
    });

    test('throws when aggregatorList has more than 1 element', () => {
        expect(() => new ListAggModifier({
            type: addition,
            startingValue: 0,
            aggregatorList: [{ items: [] }, { items: [] }],  // 2 elements, should be 1
            keys: [['items'], ['val']],
            aggregatorCallback: () => ({ value: 0, explanation: 'test' }),
        })).toThrow();
    });

    test('getVariables navigates key path correctly', () => {
        const a = v(5, 'a');
        const b = v(3, 'b');
        const root = { items: [{ val: a }, { val: b }] };

        const listMod = new ListAggModifier({
            type: addition,
            startingValue: 0,
            aggregate: root,
            keys: [['items'], ['val']],
            aggregatorCallback: (variable, variables) => ({
                value: variables.reduce((sum, vr) => sum + vr.currentValue, 0),
                explanation: 'sum',
            }),
        });
        // 5 + 3 = 8
        expect(listMod.variable.currentValue).toBeCloseTo(8);
    });

    test('throws when key path leads to non-Variable', () => {
        const root = { items: [{ val: 'not a variable' }] };
        expect(() => new ListAggModifier({
            type: addition,
            startingValue: 0,
            aggregate: root,
            keys: [['items'], ['val']],
            aggregatorCallback: () => ({ value: 0, explanation: 'test' }),
        })).toThrow();
    });

    test('throws when key path leads to undefined', () => {
        const root = { items: [{ notVal: v(1, 'x') }] };
        expect(() => new ListAggModifier({
            type: addition,
            startingValue: 0,
            aggregate: root,
            keys: [['items'], ['val']],  // 'val' doesn't exist on items
            aggregatorCallback: () => ({ value: 0, explanation: 'test' }),
        })).toThrow();
    });

    test('handles empty list (sum = 0)', () => {
        const root = { items: [] };
        const listMod = new ListAggModifier({
            type: addition,
            startingValue: 0,
            aggregate: root,
            keys: [['items'], ['val']],
            aggregatorCallback: (variable, variables) => ({
                value: variables.reduce((sum, vr) => sum + vr.currentValue, 0),
                explanation: 'sum',
            }),
        });
        expect(listMod.variable.currentValue).toBeCloseTo(0);
    });
});

// ─── SumAggModifier (extended) ────────────────────────────────────────────────

describe('SumAggModifier — extended', () => {
    // NOTE: useModifiers=false is a known broken path — the SumAggModifier callback
    // returns { value, text } but AggregatorModifier.aggregate() reads result.explanation
    // (undefined), causing "Need explanation" to throw. This is a known bug documented
    // in the variable system knowledge.md. We test only the working path (useModifiers=true).

    test('useModifiers=true (default) uses modifier-based aggregation', () => {
        const a = v(4, 'a');
        const b = v(6, 'b');
        const root = { items: [{ val: a }, { val: b }] };
        const target = v(0, 'total');

        const sumMod = new SumAggModifier({
            aggregate: root,
            keys: [['items'], ['val']],
            type: addition,
            // useModifiers defaults to true
        });
        target.addModifier(sumMod);
        expect(target.currentValue).toBeCloseTo(10);
    });

    test('reacts to changes in source variables', () => {
        const a = v(4, 'a');
        const b = v(6, 'b');
        const root = { items: [{ val: a }, { val: b }] };
        const target = v(0, 'total');

        const sumMod = new SumAggModifier({
            aggregate: root,
            keys: [['items'], ['val']],
            type: addition,
        });
        target.addModifier(sumMod);
        expect(target.currentValue).toBeCloseTo(10);

        b.setNewBaseValue(10, 'update b');
        expect(target.currentValue).toBeCloseTo(14);
    });

    test('useModifiers=false throws due to known bug (result.text vs result.explanation)', () => {
        // SumAggModifier with useModifiers=false returns { value, text } but
        // AggregatorModifier.aggregate() reads result.explanation — this is a known bug.
        const a = v(4, 'a');
        const root = { items: [{ val: a }] };
        expect(() => new SumAggModifier({
            aggregate: root,
            keys: [['items'], ['val']],
            type: addition,
            useModifiers: false,
        })).toThrow('Need explanation');
    });
});

// ─── Regression tests ─────────────────────────────────────────────────────────

describe('Subscriptions are cleaned up', () => {
    test('a removed modifier no longer recalculates its old parent', () => {
        const x = v(10);
        const inner = v(5, 'inner');
        const m = new VariableModifier({ variable: inner, type: addition });
        x.addModifier(m);
        x.removeModifier(m);
        const recalculate = jest.spyOn(x, 'recalculate');
        inner.setNewBaseValue(99, 'change after remove');
        expect(recalculate).not.toHaveBeenCalled();
    });

    test('a modifier that is removed and added back works again', () => {
        const x = v(10);
        const inner = v(5, 'inner');
        const m = new VariableModifier({ variable: inner, type: addition });
        for (let i = 0; i < 3; i++) {
            x.addModifier(m);
            x.removeModifier(m);
        }
        inner.setNewBaseValue(6, 'changed while the modifier was removed');
        x.addModifier(m);
        expect(x.currentValue).toBe(16);
        inner.setNewBaseValue(7, 'changed after adding back');
        expect(x.currentValue).toBe(17);
        expect(inner.subscriptions).toHaveLength(1);
    });

    test('a modifier on two Variables keeps working on one after removal from the other', () => {
        const x = v(10);
        const y = v(20);
        const inner = v(5, 'inner');
        const m = new VariableModifier({ variable: inner, type: addition });
        x.addModifier(m);
        y.addModifier(m);
        x.removeModifier(m);
        inner.setNewBaseValue(6, 'changed');
        expect(x.currentValue).toBe(10);
        expect(y.currentValue).toBe(26);
    });

    test('setModifiers with an overlapping list keeps exactly one subscription per modifier', () => {
        const x = v(10);
        const [a, b, c] = [1, 2, 3].map(value => v(value));
        const [modA, modB, modC] = [a, b, c].map(variable => new VariableModifier({ variable, type: addition }));
        x.setModifiers([modA, modB]);
        x.setModifiers([modB, modC]);
        expect([a, b, c].map(variable => variable.subscriptions.length)).toEqual([0, 1, 1]);
        b.setNewBaseValue(20, 'changed');
        c.setNewBaseValue(30, 'changed');
        expect(x.currentValue).toBe(60);
    });

    test('a modifier that was never added to anything does not subscribe to its variable', () => {
        const inner = v(5);
        new VariableModifier({ variable: inner, type: addition });
        expect(inner.subscriptions).toHaveLength(0);
    });

    test('init() does not subscribe to min/max a second time', () => {
        const minVar = v(0);
        const maxVar = v(10);
        const x = new Variable({ startingValue: 5, min: minVar, max: maxVar });
        minVar.init = maxVar.init = undefined; // Their own init() would clear the subscriptions we're counting
        x.init();
        expect(minVar.subscriptions).toHaveLength(1);
        expect(maxVar.subscriptions).toHaveLength(1);
        maxVar.setNewBaseValue(3, 'lower max');
        expect(x.currentValue).toBe(3);
    });

    test('SumAggModifier does not add subscriptions when its sources change', () => {
        const items = [{ amount: v(1) }, { amount: v(2) }];
        const sum = new SumAggModifier({ aggregate: { items }, keys: [['items'], ['amount']], type: addition });
        const x = new Variable({ startingValue: 0, modifiers: [sum] });
        const before = items.map(item => item.amount.subscriptions.length);
        const modifiersBefore = [...sum.variable.modifiers];
        for (let i = 0; i < 20; i++) {
            items[0].amount.setNewBaseValue(10 + i, 'changed');
        }
        expect(items.map(item => item.amount.subscriptions.length)).toEqual(before);
        expect(x.currentValue).toBe(31);
        expect(sum.variable.modifiers.every((modifier, i) => modifier === modifiersBefore[i])).toBe(true); // Not rebuilt
    });

    test('SumAggModifier follows items being added and removed', () => {
        const [a, b, c] = [1, 2, 3].map(value => ({ amount: v(value) }));
        const owner = { items: [a, b] };
        const sum = new SumAggModifier({ aggregate: owner, keys: [['items'], ['amount']], type: addition });
        owner.items = [b, c];
        sum.resubscribeToVariables();
        expect(sum.variable.currentValue).toBe(5);
        expect(a.amount.subscriptions).toHaveLength(0);
        c.amount.setNewBaseValue(30, 'changed');
        expect(sum.variable.currentValue).toBe(32);
    });
});

describe('Subscriber order', () => {
    test('a missing priority counts as 0', () => {
        const x = v(0);
        const order = [];
        for (let i = 0; i < 15; i++) {
            x.subscribe(() => order.push('default'));
        }
        x.subscribe(() => order.push('low'), -1);
        x.subscribe(() => order.push('high'), 1000);
        x.setNewBaseValue(1, 'trigger');
        expect(order).toEqual(['high', ...Array(15).fill('default'), 'low']);
    });

    test('min/max subscriptions have a numeric priority, also after init()', () => {
        const bound = v(10);
        const x = new Variable({ startingValue: 5, max: bound });
        const y = new Variable({ startingValue: 15, min: bound });
        expect(bound.subscriptions.map(sub => sub.priority)).toEqual([1, 1]);
        bound.init = undefined; // Its own init() would clear the subscriptions we're checking
        x.init();
        y.init();
        expect(bound.subscriptions.every(sub => sub.priority === 1)).toBe(true);
    });
});

describe('Errors while recalculating', () => {
    test('a throwing subscriber does not silence the next change', () => {
        const x = v(0);
        const cb = jest.fn(() => { throw Error('broken subscriber'); });
        x.subscribe(cb);
        expect(() => x.setNewBaseValue(1, 'first')).toThrow('broken subscriber');
        expect(() => x.setNewBaseValue(2, 'second')).toThrow('broken subscriber');
        expect(cb).toHaveBeenCalledTimes(2);
    });

    test('a Variable recovers after one of its modifiers threw', () => {
        const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
        const divisor = v(2);
        const x = new Variable({ startingValue: 10, modifiers: [new VariableModifier({ variable: divisor, type: division })] });
        const cb = jest.fn();
        x.subscribe(cb);
        divisor.setNewBaseValue(0, 'cannot divide by this');
        expect(consoleError).toHaveBeenCalledTimes(1);
        divisor.setNewBaseValue(5, 'fine again');
        expect(x.currentValue).toBe(2);
        expect(cb).toHaveBeenCalledTimes(1);
        consoleError.mockRestore();
    });
});

describe('Changes made by subscribers while notifying', () => {
    test('a subscriber added while notifying does not shift the others', () => {
        const x = v(0);
        const order = [];
        x.subscribe(() => {
            order.push('a');
            if (order.length === 1) {
                x.subscribe(() => order.push('new'), 5);
            }
        });
        x.subscribe(() => order.push('b'));
        x.setNewBaseValue(1, 'first');
        expect(order).toEqual(['a', 'b']);
        x.setNewBaseValue(2, 'second');
        expect(order).toEqual(['a', 'b', 'new', 'a', 'b']);
    });

    test('a subscriber removed while notifying is not called any more', () => {
        const x = v(0);
        const cb = jest.fn();
        x.subscribe(() => x.unsubscribe(cb), 1);
        x.subscribe(cb, 0);
        x.setNewBaseValue(1, 'trigger');
        expect(cb).not.toHaveBeenCalled();
    });

    test('if a subscriber changes the Variable again, earlier subscribers get the final value', () => {
        const x = v(0);
        const copy = new Variable({ startingValue: 0, modifiers: [new VariableModifier({ variable: x, type: addition })] });
        x.subscribe(() => {
            if (x.baseValue > 10) {
                x.setNewBaseValue(10, 'too high');
            }
        });
        x.setNewBaseValue(50, 'trigger');
        expect(x.currentValue).toBe(10);
        expect(copy.currentValue).toBe(10);
    });

    test('a feedback loop that never settles still stops', () => {
        const x = v(0);
        const cb = jest.fn(() => x.setNewBaseValue(x.baseValue + 1, 'up'));
        x.subscribe(cb);
        x.setNewBaseValue(1, 'trigger');
        expect(cb.mock.calls.length).toBeLessThan(20);
    });
});
