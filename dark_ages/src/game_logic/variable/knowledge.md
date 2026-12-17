# Variable System

Core reactive state management system. All files in `src/game_logic/variable/`.

## Instructions for AI Assistants

> **Read this before making any changes.**
>
> - **Always update all relevant knowledge.md files** when you make changes, add features, or fix bugs.
> - **Do not make game design decisions without asking.** If unsure whether something is a feature or a bug, ask. Lean towards asking.
> - **Bugs may be fixed without confirmation**, but if you are unsure whether something is intentional, ask first.
> - **The developer's notes (handwritten_notes.md) are rough** — the problems are likely real but the proposed solutions may be wrong. Use them as direction, not prescription.
> - **Do not assume the developer will catch mistakes in your edits.** Be conservative and explicit.

There are knowledge.md files like this one at most levels of the repo, read those if you are missing context for a task. Always update all relevant knowledge.md files as you make changes/add features/fix bugs etc...

## File Index

| File | Purpose |
|------|---------|
| `variable.js` | `Variable` base class + `VariableComponent` React component |
| `modifier.js` | `AbstractModifier`, `UnaryModifier`, `VariableModifier` + type constants |
| `aggregator.js` | `AggregatorModifier` — subscribes to a list of objects and aggregates |
| `listAggModifier.js` | `ListAggModifier` — aggregates over a list accessed via key path |
| `sumAgg.js` | `SumAggModifier` — sums a list of variables |
| `cumulator.js` | `Cumulator` — Variable that banks its value each timer tick |
| `trendingVariable.js` | `TrendingVariable` — Variable that smoothly trends toward a target |
| `variable.test.js` | Unit tests for all variable system files |

---

## `variable.js` — Variable

### Overview

`Variable` is the fundamental unit of game state. Every numeric value in the game (population, happiness, productivity, resource amounts, prices, etc.) is a `Variable`. Variables are reactive: when a value changes, all subscribers are notified in priority order.

### Constructor Props

| Prop | Type | Description |
|------|------|-------------|
| `name` | string | Display name (default: `'unnamed variable'`) |
| `owner` | object | Reference to owning object (for display) |
| `startingValue` | number | Initial base value (default: 0) |
| `modifiers` | AbstractModifier[] | Initial modifiers |
| `min` | Variable | Minimum bound (itself a Variable) |
| `max` | Variable | Maximum bound (itself a Variable) |
| `minRelativeChange` | number | Smaller relative changes of `currentValue` are ignored (default: 2e-5). 0 for a stock, where they add up |
| `displayRound` | number | Decimal places for display (default: 2) |
| `printSubs` | boolean | Debug: log subscription events |
| `visualAlerts` | function | `(variable) => string[] | null` — returns alert strings when conditions met |

### Internal State

- `baseValue`: the "raw" value before modifiers
- `currentValue`: `baseValue` after all modifiers applied
- `modifiers`: sorted array of `AbstractModifier` objects
- `subscriptions`: sorted array of `{callback, priority}` objects
- `explanations`: full array of explanation objects (for expanded tooltip)
- `abridgedExplanations`: only explanations where value actually changed
- `baseValueExplanations`: explanation for the base value itself
- `currentDepth`: recursion guard (how many `recalculate` calls of this Variable are currently running)
- `_changedWhileNotifying`: set when the guard held back a notification, see `recalculate`
- `_subscriptionSources`: `WeakMap<source, subscription>`: our subscription to each modifier and to `min`/`max`

### `setNewBaseValue(baseValue, explanations, indent=0)`

Sets `baseValue` and triggers `recalculate` if the value changed. Throws if `explanations` is undefined. Clamps to `min`/`max` if set. With the same value but another explanation, only the tooltip is updated. An explanation can also be `{text, variable, type, textPriority: true}`, to link to another Variable (see `allocation.js`). The `explanations` parameter can be a string or array of strings.

**Important**: `explanations` is required — passing `undefined` throws `Error("Need explanation")`.

### `recalculate(reason, indent, quietly)`

1. Increments `currentDepth` (unless `quietly=true`)
2. Sorts modifiers by priority (ascending)
3. Applies each modifier in order: `result = modifier.modify(value, indent, displayRound)`
4. Clamps to `min`/`max`
5. Epsilon check: only updates `currentValue` and calls subscribers if change is significant:
   - `absChange > 1e-8` AND `absChange / |currentValue| > 2e-5`
6. If `currentDepth < 2`: calls the subscribers. Otherwise only sets `_changedWhileNotifying`
7. Decreases `currentDepth` again (unless `quietly=true`), also if something threw. The error still propagates

The depth guard (`currentDepth < 2`) prevents infinite recursion when subscribers trigger further recalculations. This means a chain of A→B→C→A will be cut at depth 2.

**Notifying until settled**: when the guard cuts a chain, A has a new value but the subscribers that already ran still use the old one. So once A is done notifying, it notifies again, until A no longer changes (`_notifyUntilSettled`, at most `maxNotifyRounds` = 10 rounds; normally 1-4 are needed). For a real feedback loop (population → homelessness → population decline → population) each round is one step of a fixed-point iteration. Without this, e.g. a village's coal demand stayed at 9.3 instead of 17.5. Before 2026-12-17 this was hidden by leaked duplicate subscriptions, which happened to recalculate everything several times.

### `addModifier(modifier)` / `removeModifier(modifier)` / `setModifiers(modifiers)`

- `addModifier`: appends to modifiers list, calls `setModifiers`
- `removeModifier`: validates modifier exists, filters list, calls `setModifiers`
- `setModifiers`: unsubscribes from modifiers that are no longer in the list, subscribes to the new ones, triggers `recalculate`. Modifiers that stay keep their subscription. The list is copied

### `subscribeToModifiers()`

Subscribes to each modifier that we aren't subscribed to yet. When the modifier changes, calls `this.recalculate(...)`. Stores the subscription via `_addSubscriptionSource`. An error in that `recalculate` is logged with `console.error`, not thrown further, and the subscription stays. `subscribeToMinMax()` does the same for `min`/`max` (priority 1).

### `subscribe(callback, priority, reason)` / `unsubscribe(callbackOrSub)`

- `subscribe`: adds `{callback, priority}` to `subscriptions`, sorted by priority descending (default 0; equal priorities run in the order they subscribed), returns the subscription object. Mind the argument order: the reason comes last
- `unsubscribe`: filters by reference equality (accepts either the subscription object or the callback function)

### `callSubscribers(indent)`

Calls each subscription's callback. If a callback returns `false`, the subscription is removed (self-unsubscribing pattern used by `TemporaryModifierBonus`).

Subscribers may subscribe or unsubscribe others meanwhile: ones that were removed are skipped, new ones are first called on the next change.

### `init()`

Called after deserialization to re-establish subscriptions. Order:
1. Clears all subscriptions, both by others to this Variable and by this Variable to its modifiers/`min`/`max`
2. Initializes `min` and `max` if they have `init()`
3. Initializes each modifier
4. Calls `subscribeToModifiers()`
5. Re-subscribes to `min`/`max` changes
6. Restores `_savedSubscriptionPriorities` (from save/load)
7. Calls `recalculate('init after load', 0)`

Uses `_initializing` flag to prevent recursive initialization.

### Epsilon Check Details

```js
let eps = 1e-8;
let absChange = Math.abs(this.currentValue - value);
if (this.currentValue === undefined || (Math.abs(absChange) > eps && (Math.abs(this.currentValue) < eps || absChange / Math.abs(this.currentValue) > 2e-5))) {
    // update and notify
}
```

The condition fires if the absolute change exceeds `1e-8` AND either:
- `currentValue` is itself near zero (skip the relative check entirely — any absolute change matters), or
- the relative change exceeds `minRelativeChange`, `2e-5` by default (suppress noise on large values)

This guards against the original bug where `currentValue = 0` caused `absChange / 0 = Infinity`, always triggering subscribers regardless of the absolute epsilon.

### Static Properties

- `Variable.logText`: string accumulator for calculation logging
- `Variable.maxStackTrack`: unused
- `Variable.logging`: if true, appends to `logText` during `recalculate`

### `makeTextFile(text)`

Creates a Blob URL for downloading `Variable.logText` as a text file. Used in `SettlementComponent` for the "Calculation Log" link.

---

## `VariableComponent` (React)

React component that subscribes to a `Variable` and re-renders when it changes.

### Props

| Prop | Default | Description |
|------|---------|-------------|
| `variable` | required | The Variable to display |
| `showName` | true | Show variable name |
| `showOwner` | true | Show owner name prefix |
| `showBase` | false | Show `baseValue` instead of `currentValue` |
| `showMax` | false | Show `/maxValue` suffix |
| `expanded` | false | Show full explanation list instead of tooltip |
| `style` | — | Extra CSS styles |
| `description` | — | If provided, prepended as an italic line at the top of the Variable's own tooltip. Use this instead of wrapping in `CustomTooltip` — avoids double-tooltip layering. |

### Lifecycle

- `componentDidMount`: subscribes to variable, sets `subscribed = true`
- `componentWillUnmount`: unsubscribes
- `componentDidUpdate`: if `props.variable` changed, calls `ingestProps` to re-subscribe

### `render(extraChildren, extraStyle, miscProps)`

Renders:
1. `HTMLTooltip` wrapping the value display (when not expanded)
2. Tooltip content: bold variable name header + `abridgedExplanations` mapped to HTML spans
3. Value display: `ownerText + nameText + preText + displayValue + maxText + children + extraChildren`
4. Clicking owner text: `Logger.setInspect(variable.owner)`
5. Clicking value: `Logger.setInspect(variable)`
6. Clicking explanation with `variable`: `Logger.setInspect(explanation.variable)`

When `expanded=true`: renders explanation list inline instead of in tooltip.

`visualAlerts`: if `variable.visualAlerts(variable)` returns strings, they are appended to explanations and the value is rendered in red.

**Tooltip styling (updated):**
- A bold variable name header is prepended to `abridgedExplanations` when the variable has a non-unnamed name and there are explanations to show. Styled with `textAlign: left`, `color: #444`, bottom border `#e0e0e8`.
- Explanation spans with a nested `variable` use an `innerPillStyle` — monospace, `#f7f7f9` background, `#c8c8d0` border, `border-radius: 3px` — to visually distinguish hoverable sub-values.
- Plain text explanations use `color: #555`; variable-linked explanations use `color: #444`.
- Description prop span uses `color: #666`, italic.
- All explanation spans use `display: block` for consistent line breaks.
- **`= finalValue` footer**: when `abridgedExplanations` contains at least one modifier entry (detected by `typeof e === 'object' && e.type`), a bold `= {displayValue}` line is appended at the bottom, separated by `borderTop: '1px solid #e0e0e8'`. Matches the tutorial demo's `= 0.82` line. Not shown for variables with no modifiers (base value only).
- **Depth-aware placement**: `VariableComponent` uses `HTMLTooltip` from `utils.js`. `HTMLTooltip` reads `TooltipDepthContext` — when a `VariableComponent` is rendered inside another tooltip's `title` (depth ≥ 1), its tooltip opens rightward instead of downward. This is automatic — no changes needed in `VariableComponent` itself.
- **Variable pill rendering — two branches**: `mapExplanationToHTML` has two branches for explanations with a `variable` field:
  - **`textPriority: true`** (complex types: `scaledAddition`, `scaledMultiplication`, `invLogit`): renders the full descriptive text (e.g. `"Added health scaled by ... 0.00035+0.00026 -> 0.00061"`) followed by a hoverable `VariableComponent` pill. The pill lets the player drill into the variable's own tooltip breakdown.
  - **No `textPriority`** (simple types: `addition`, `subtraction`, `multiplication`, `division`, `exponentiation`, `min`, `max`, `minBase`, `roundTo`): renders `"{titleCase(type)} with [pill]"` — the pill already shows the variable name and value, so no separate text is needed.
  - Previously, `scaledAddition` and `scaledMultiplication` used `textPriority: true` but the renderer showed only plain text (no pill). `invLogit` had no `variable` field at all. Both issues are now fixed: all three complex types produce a hoverable pill alongside their descriptive text.

---

## `modifier.js` — Modifiers

### Modifier Type Constants

```js
export const multiplication = 'multiplication';
export const addition = 'addition';
export const subtraction = 'subtraction';
export const division = 'division';
export const exponentiation = 'exponentiation';
export const invLogit = 'invLogit';
export const min = 'min';
export const minBase = 'min with base value';
export const max = 'max';
export const castInt = 'castInt';
export const roundTo = 'round to decimal';
export const scaledAddition = 'scaledAddition';
export const scaledMultiplication = 'scaledMultiplication';
export const greaterThan = 'greaterThan';  // unused
export const lesserThan = 'lesserThan';    // unused
```

### Priority Constants

```js
export const priority = {
    addition: 1,
    scaledAddition: 1,
    subtraction: 2,
    multiplication: 3,
    scaledMultiplication: 3,
    division: 4,
    exponentiation: 5
};
```

Modifiers are applied in ascending priority order. Lower number = applied first. Custom priorities can override these.

### `AbstractModifier`

Base class. Props: `name`, `type` (required).

- `subscribe(callback, priority=0)`, `unsubscribe(subscription)`, `callSubscribers(indent)`: work like those of `Variable`, but `unsubscribe` only takes the subscription object

### `UnaryModifier`

A modifier that takes no variable input. Currently only supports `castInt`.

Props: `customPriority` (required), `type`.

`modify(value)`: returns `{result: parseInt(value), text: "Cast to integer"}`.

### `VariableModifier`

The main modifier type. Wraps a `Variable` and applies an operation.

**Constructor props**:
- `variable`: existing Variable to use as the modifier value
- OR `startingValue` + optional `modifiers`: creates a new `Variable` internally
- `object` + `keys`: lazy Variable lookup (re-resolved on each `modify` call)
- `type`: modifier type constant (required)
- `customPriority`: overrides default priority for this type
- `invLogitSpeed`: required for `invLogit` type
- `scale`, `bias`, `offset`, `exponent`: for `scaledAddition`, `scaledMultiplication`, `invLogit`

**`modify(value, indent, displayRound)`** — applies the operation:

| Type | Formula | Notes |
|------|---------|-------|
| `addition` | `value + variable.currentValue` | |
| `subtraction` | `value - variable.currentValue` | |
| `multiplication` | `value × variable.currentValue` | |
| `division` | `value / variable.currentValue` | throws if variable = 0 |
| `exponentiation` | `value ^ variable.currentValue` | |
| `scaledAddition` | `value + scaleValue(variable.currentValue)` | |
| `scaledMultiplication` | `value × scaleValue(variable.currentValue)` | |
| `invLogit` | S-curve transform on `value` using variable as midpoint | |
| `min` | `Math.min(value, variable.currentValue)` | |
| `max` | `Math.max(value, variable.currentValue)` | |
| `minBase` | `Math.min(value, variable.baseValue)` | uses baseValue not currentValue |
| `roundTo` | `roundNumber(value, variable.currentValue)` | |
| `castInt` | not handled here (UnaryModifier) | throws |

**`scaleValue(x)`**:
```
if x < offset: x = offset
if offset: x = x - offset
scaledValue = bias + scale × x^exponent
```

**`invLogit` formula** (S-curve, domain 0..1 → range 0..1):
```
r = -ln(2) / ln(variable.currentValue)   // variable is the midpoint
if value <= 0: result = 0
elif value >= 1: result = 1
else: result = 1 / (1 + (value^r / (1 - value^r))^(-invLogitSpeed))
result = scaleValue(result)
```
The midpoint variable controls where the S-curve crosses 0.5. `invLogitSpeed` controls steepness.

**Lifecycle**: a modifier listens to its `variable` only while something is subscribed to the modifier itself. The first `subscribe()` starts listening, the last `unsubscribe()` stops it. So:
- a modifier that was removed everywhere can be garbage collected and leaves nothing behind on its variable
- it can be added back later and works again
- it can sit on several Variables at once (e.g. `generalProductivityModifier`)

**`resubscribeToVariable(indent)`**: only does something with `object`/`keys` lookup. Resolves the variable and moves the subscription over if it is a different one. If that changed the value, calls `callSubscribers`.

**`getVariable()`**: traverses `object[keys[0]][keys[1]]...` to find the Variable.

**`priority()`**: returns `customPriority` if set, else looks up in `priority` constants dict.

---

## `aggregator.js` — AggregatorModifier

Extends `VariableModifier`. Aggregates over a list of objects to compute a Variable's value.

### Constructor Props

- `aggregatorCallback`: `(variable, variables) => {value, explanation} | {modifiers}` — computes the aggregated result
- `aggregatorList`: array of objects to aggregate over
- OR `aggregate`: single object (wrapped in array)
- `keys`: array of key-path arrays for navigating from each object to its Variable

### `aggregate(indent)`

Calls `aggregatorCallback(this.variable, this.variables)`. If result has `modifiers`, calls `variable.setModifiers(result.modifiers)`. Otherwise calls `variable.setNewBaseValue(result.value, result.explanation)`.

### `getVariables(aggregatorList, keysList)`

For each object in `aggregatorList`, navigates `keysList[index]` (array of key arrays) to find the Variable.

### `resubscribeToVariables(indent)`

Resolves the variables. If the list is different from before, moves the subscriptions over to the new ones. Always calls `aggregate()`. An aggregator is always subscribed to its source variables, also when nothing uses it as a modifier, because `aggregator.variable` is often used directly (e.g. `settlement.jobsTaken.variable`).

### `modify(value, indent)`

Calls `resubscribeToVariables(indent)` then `super.modify(value, indent)`.

---

## `listAggModifier.js` — ListAggModifier

Extends `AggregatorModifier`. Aggregates over a list accessed via a key path from a single root object.

### Constructor Validation

- `keys` must have exactly length 2
- `keys[0]` and `keys[1]` must not be nested arrays (1D only)
- `aggregatorList` must have exactly 1 element

### `getVariables(aggregatorList, keys)`

1. Navigate from `aggregatorList[0]` using `keys[0]` to get the list
2. For each item in the list, navigate using `keys[1]` to get the Variable
3. Returns array of Variables

Example usage (from `game.js`):
```js
new SumAggModifier({
    aggregate: this,           // aggregatorList = [game]
    keys: [
        ["settlements"],       // keys[0]: game.settlements (the list)
        ["market", "netMarketIncome"]  // keys[1]: settlement.market.netMarketIncome
    ],
    type: addition
})
```

---

## `sumAgg.js` — SumAggModifier

Extends `ListAggModifier`. Sums all variables in the list.

### `aggregatorCallback(variable, variables, modifiers=props.useModifiers)`

If `modifiers=false` (or `useModifiers=false`):
- Returns `{value: sum of currentValues, text: description string}`

If `modifiers=true` (default):
- Returns `{modifiers}` with one `addition` `VariableModifier` per variable. They are only rebuilt when the list of variables changes
- This sets the target variable's modifiers to be the sum of all source variables

The modifier approach is preferred as it maintains reactivity — the target Variable automatically updates when any source changes.

---

## `cumulator.js` — Cumulator

Optional prop `timerPriority` (default 0): the priority of its subscription to the timer. Lower means that it banks its value later in the tick.

Extends `Variable`. Represents a value that accumulates over time (e.g. resources, population, treasury).

### Constructor Props

- `timer`: required Timer Variable

### Behaviour

On each timer tick: `aggregate()` is called.
- Sets `valueAtTurnStart = currentValue`
- Computes `excessAmount`: if `max` is set, applies all modifiers to `baseValue` directly (without clamping) to get the true uncapped value, then `excessAmount = max(0, uncapped - max.currentValue)`. Otherwise `excessAmount = 0`.
- If `baseValue !== currentValue`: calls `setNewBaseValue(currentValue, ...)` — "banks" the accumulated change

`recalculateLastChange()`: `expectedChange = currentValue - baseValue` — the net change from all modifiers for this tick.

Subscribes to itself (priority 1) to keep `expectedChange` up to date.

### `excessAmount`

Field set after each `aggregate()` call. Holds the amount of production that could not be stored because storage was full.

**Bug fixed**: Previously `aggregate()` used `expectedChange = currentValue - baseValue` to compute the uncapped value. Since `currentValue` is already clamped to `max`, `baseValue + expectedChange = currentValue ≤ max`, so `excessAmount` was always 0. Fix: `aggregate()` now applies all modifiers to `baseValue` directly (without min/max clamping) to get the true uncapped value.

**Note**: `excessAmount` is still set by `aggregate()` on each tick (for historical tracking). The reactive auto-sell system uses `ResourceStorage.expectedExcess` instead — a separate Variable that updates immediately without waiting for a tick.

### `CumulatorComponent`

Extends `VariableComponent`. Shows `(+expectedChange)` or `(-expectedChange)` suffix.

Default props: `showChange: true`, `showMax: true`.

**`deltaOnly` mode**: when `deltaOnly={true}` is passed as a prop, only the colored delta span is rendered (no current value, no max). Used by `BuildingComponent` to show the per-tick change inline next to a building.

**`deltaLabel` prop**: when `deltaOnly={true}`, an optional `deltaLabel` string can be passed. It is prepended before the colored change value in the delta span — e.g. `deltaLabel="🌾 daily change: "` renders as `🌾 daily change: +2.4` (colored green/red). If omitted, only the change value is shown.

### Usage Pattern

A `Cumulator` with supply and demand modifiers:
```
baseValue = amount at start of turn
currentValue = baseValue + supply - demand (from modifiers)
On tick: baseValue = currentValue (banks the change)
excessAmount = max(0, (baseValue + expectedChange) - max)  [if max is set]
```

This means `baseValue` always represents the amount at the start of the current tick, and `currentValue` represents the projected amount at the end.

---

## `trendingVariable.js` — TrendingVariable

Extends `Variable`. Smoothly interpolates `currentValue` toward a target, preventing instant jumps.

### Constructor Props

- `timer`: required Timer Variable
- `trendingRoundTo`: decimal places for rounding (required — prevents micro-oscillations)
- `trendingSpeed`: speed for both directions (OR use `trendingUpSpeed` + `trendingDownSpeed`)
- `trendingUpSpeed`: speed when trending upward (0..1, where 1 = instant)
- `trendingDownSpeed`: speed when trending downward (0..1)
- `smallestTrend`: minimum change before snapping to target (prevents infinite approach)

### `recalculate(reason, indent)`

Overrides parent. Calls `super.recalculate(..., quietly=true)` to compute the target value without notifying subscribers, then calls `trend(indent)` to apply the smoothing. Does not manually manage `currentDepth` — the parent handles it via the `quietly` flag.

### `trend(indent)`

```
currentlyTrendingTo = round(currentValue, trendingRoundTo)
if trendingValueAtTurnStart undefined: trendingValueAtTurnStart = currentlyTrendingTo

speed = trendingDownSpeed if trending down, trendingUpSpeed if trending up, else 1

currentValue = speed × currentlyTrendingTo + (1 - speed) × trendingValueAtTurnStart
trendingChange = currentValue - trendingValueAtTurnStart

if |currentValue - currentlyTrendingTo| < smallestTrend: snap to target

currentValue = round(currentValue, trendingRoundTo)
callSubscribers(indent + 1)
```

### `storeCurrentValue()`

Called on each timer tick. Sets `trendingValueAtTurnStart = currentValue`, then calls `recalculate('new turn', 0)`.

### `forceResetTrend()`

Calls `super.recalculate` quietly to get the true current value, then sets `trendingValueAtTurnStart = currentValue` and calls `recalculate` normally. Used during settlement construction to initialize health/happiness without trending.

### `TrendingVariableComponent`

Extends `VariableComponent`. Shows an arrow + target suffix and colours the value green/red based on `trendingChange`.

**Display format:** `43 (↑62)` — main value followed by a dimmed `(↑target)` suffix at `0.85em` / `opacity: 0.7`.

**Arrow logic:**
- `trendingChange < -eps` → red text, `↓` arrow
- `trendingChange > eps` → green text, `↑` arrow
- otherwise → default colour, `→` arrow

**Note:** The stats bar (`renderStatsBar` in `settlement.js`) does **not** apply `fontWeight: 'bold'` to these components; font size is `1.05em`.

Default props: `showTrending: true`, `showMax: true`.

---

## Key Design Patterns

### Pattern 1: Variable as Modifier Input

The most common pattern — a Variable whose value feeds into another Variable:
```js
let productivity = new Variable({name: "productivity", startingValue: 1});
let healthEffect = new Variable({name: "health effect", startingValue: 0, modifiers: [
    new VariableModifier({variable: health, type: addition}),
    new VariableModifier({type: invLogit, ...})
]});
productivity.addModifier(new VariableModifier({variable: healthEffect, type: multiplication}));
```

### Pattern 2: SumAggModifier for Dynamic Lists

When you need to sum a property across a dynamic list:
```js
this.totalJobs = new SumAggModifier({
    aggregate: this,
    keys: [["resourceBuildings"], ["totalJobs"]],
    type: addition
});
// this.totalJobs.variable holds the sum
```

### Pattern 3: Cumulator for Accumulating Resources

```js
this.food = new Cumulator({
    name: "food amount",
    startingValue: 0,
    min: zero,
    max: totalStorage,
    timer: gameClock,
    modifiers: [supplyModifier, demandModifier]
});
// Each tick: food.baseValue = food.currentValue (banks the net change)
```

### Pattern 4: TrendingVariable for Smooth Stats

```js
this.happiness = new TrendingVariable({
    name: "happiness",
    startingValue: 0.05,
    trendingRoundTo: 3,
    timer: gameClock,
    trendingUpSpeed: 0.1,    // slow to improve
    trendingDownSpeed: 0.2,  // faster to worsen
    smallestTrend: 0.009,
    min: zero
});
```

### Pattern 5: Self-Removing Subscription

```js
this.timer.subscribe(() => {
    if (this.durationFactor.currentValue >= 1) {
        settlement[this.variableAccessor].removeModifier(this.modifier);
        return false; // returning false removes this subscription
    }
});
```

### Pattern 6: Lazy Variable Lookup

```js
new VariableModifier({
    object: settlement,
    keys: ["leader", "legitimacy"],  // resolved on each modify() call
    type: addition
})
```
Used when the target Variable may change (e.g. when a settlement's leader changes).

---

## Performance Considerations

From the developer's handwritten notes:
- **Happiness and health should be rounded to 3dp** to reduce subscriber cascade frequency — `TrendingVariable` already does this via `trendingRoundTo`, but the underlying modifiers may still fire frequently
- **Building productivity should have a `roundTo 3` modifier** — currently only `generalProductivity` has this. Suggested implementation: `new VariableModifier({type: roundTo, startingValue: 3, customPriority: 200})` added to each building's `productivity` Variable.
- **Bankruptcy state changes are expensive** — when `bankrupt` flips between 0 and 1, it triggers a cascade through all market `buyProp` Variables across all settlements. Developer suggests examining via logging to find the bottleneck; rounding to dp may help.
- **Subscription chain length**: each Variable in a chain adds latency; deep chains (e.g. `health → unhealth → populationDecline → populationChange → populationInternal → populationExternal → unemployed → ...`) can cause many recalculations per tick

### Optimisation Ideas (from notes)
1. ✅ **Done**: `roundTo 3` modifier added to every `ResourceBuilding.productivity` Variable in `building.js` constructor (priority 200). This reduces subscriber cascade frequency when productivity changes by tiny amounts.
2. Cache `currentValue` and only recalculate when a modifier's variable actually changes (already partially done via epsilon check)
3. Batch subscription notifications (currently each change immediately propagates)
4. ✅ **Done**: subscriptions no longer accumulate (modifier lifecycle + `SumAggModifier` reusing its modifiers)

### Variable History / Plotting (Developer Idea)

> From `handwritten_notes.md`. Do not implement without confirmation.

The developer wants to add history tracking to key Variables:
- Short-term, long-term, and super-long-term history snapshots
- Plot them over time in the UI
- Snapshot `explanations` over time for debugging (e.g. to see why productivity changed 3 days ago)
- This would require adding a history buffer to `Variable` or a wrapper class, and a corresponding UI component

This is a design idea — the implementation approach is not specified. Ask before adding any history mechanism.

---

## Known Bugs & Issues

### Moderate

0. ~~**Subscription cleanup and priority**~~ — **Fixed** (2026-12-17). Removed modifiers stayed subscribed, `SumAggModifier` leaked new modifiers on every recalculation, a missing priority broke the subscriber order, and an error left `currentDepth` too high so that the next change notified nobody.

0b. **Temporary Variables are not cleaned up**: a Variable stays subscribed to its modifiers and `min`/`max` for good, as it has no `destroy()`. So Variables that are created on the fly and then dropped leave a few subscriptions behind (e.g. `durationFactor` of temporary bonuses, upgraded buildings, a replaced leader). This is a few per event, not per recalculation.

0c. **Notification order is not topological**: a Variable that depends on another one through several paths can be recalculated several times, some of them with half-updated inputs. It ends up right because of `_notifyUntilSettled`, but subscribers with side effects (like `adjustJobs`) can see the values in between.

1. **`variable.js` epsilon check with zero** (line 256): `absChange / Math.abs(this.currentValue)` when `currentValue = 0` produces `Infinity`, which is always `> 2e-5`. This means any change from 0 always triggers subscribers — probably correct but unintentional. The epsilon check guards against this: `Math.abs(this.currentValue) < eps || absChange / Math.abs(this.currentValue) > 2e-5`.

6. **`VariableModifier` with `object`/`keys` doesn't work**: the constructor always throws ("variable should be a variable..."), as it checks `this.variable` before looking it up. Nothing in the game uses this.

### Minor

7. **`Variable.init()` restores `_savedSubscriptionPriorities`** but creates empty callbacks: the restored subscriptions call `() => {}` (no-op) — they exist only to maintain priority ordering, not to actually do anything useful.

8. **`makeTextFile()`** uses a module-level `textFile` variable — only one text file URL can exist at a time. Multiple calls revoke the previous URL.

9. **`Variable.defaultProps`** and **`VariableComponent.defaultProps`** are set after class definition — this is the old React pattern; modern React uses static class properties or function component defaults.

10. **`VariableComponent.ingestProps()`**: if `wasSubscribed` is true and `forceSubscribe` is false, it unsubscribes but does not re-subscribe. This means if `props.variable` changes while the component is mounted, it will unsubscribe from the old variable but not subscribe to the new one until `componentDidUpdate` calls `ingestProps` with `forceSubscribe` defaulting to false — actually `componentDidUpdate` calls `ingestProps(this.props)` without the second argument, so `forceSubscribe=false`. The component will stop updating after a variable prop change. **This is the UIBase bug noted in the handwritten notes.**

11. **`SumAggModifier` with `useModifiers=false`** (known bug, discovered during unit testing): the `aggregatorCallback` returns `{ value, text }` but `AggregatorModifier.aggregate()` reads `result.explanation` (undefined), causing a "Need explanation" throw. The `useModifiers=false` path is therefore broken. `useModifiers=true` (the default) works correctly. Documented in `variable.test.js` `SumAggModifier — extended` suite.

12. ~~**`Cumulator.excessAmount` uses clamped `expectedChange`**~~ — **Fixed**. `aggregate()` previously computed `excessAmount = max(0, baseValue + expectedChange - max)`, but `expectedChange = currentValue - baseValue` and `currentValue` is already clamped to `max`, so `uncapped` always equalled `currentValue ≤ max`, giving `excessAmount = 0` always. Fix: `aggregate()` now applies all modifiers to `baseValue` directly (without the min/max clamp) to get the true uncapped value, then computes `excessAmount = max(0, uncapped - max)`. This is what makes auto-sell of excess goods work correctly. Regression test added in `settlement.test.js` (`'Cumulator.aggregate() sets excessAmount > 0 when storage is full and production overflows (end-to-end)'`).

---

## Unit Tests

Tests are in `variable/variable.test.js`. Run from `dark_ages/`:

```sh
PATH="/home/vincent/.nvm/versions/node/v20.10.0/bin:$PATH" npm test -- --testPathPattern="variable/variable" --watchAll=false --no-coverage
```

### Coverage

| Suite | What is tested |
|-------|---------------|
| `Variable — basic behaviour` | `currentValue`, `baseValue`, `setNewBaseValue`, epsilon guard, depth guard |
| `Variable — subscribe / unsubscribe` | subscription objects, self-removing subscriptions, priority ordering |
| `Variable — addModifier / removeModifier` | throws, cleanup, recalculate |
| `VariableModifier — all modifier types` | all 13 types including `invLogit`, `scaledAddition`, `scaledMultiplication` |
| `VariableModifier — priority ordering` | addition before multiplication, `customPriority` override |
| `VariableModifier — reactive updates` | changing inner variable propagates to parent |
| `UnaryModifier — castInt` | truncation, negative values, missing `customPriority` throws |
| `Cumulator` | timer required, `aggregate()` banks value, `expectedChange`, `excessAmount` formula, `valueAtTurnStart` |
| `TrendingVariable` | required props, trends up/down, snaps, `forceResetTrend`, `trendingChange`, `storeCurrentValue` |
| `SumAggModifier` | key path navigation, empty list, reactive updates |
| `Variable — min/max bounds react to changes` | clamping at construction, lowering max, raising min |
| `AggregatorModifier` | throws on missing props, `aggregate()` callback, reactive updates, `modifiers` result |
| `ListAggModifier` | throws on wrong keys length / aggregatorList size, key path navigation, non-Variable throws, undefined throws, empty list |
| `SumAggModifier — extended` | `useModifiers=true` default, reactive updates, `useModifiers=false` known bug documented |
| `Subscriptions are cleaned up` | removing, re-adding and sharing modifiers, overlapping `setModifiers`, `init()`, `SumAggModifier` |
| `Subscriber order` | default priority, `min`/`max` priority |
| `Errors while recalculating` | a throwing subscriber or modifier doesn't silence later changes |
| `Changes made by subscribers while notifying` | adding/removing subscribers, changing the Variable again, endless feedback |

`../characterisation.test.js` checks the same things on a whole running game.
