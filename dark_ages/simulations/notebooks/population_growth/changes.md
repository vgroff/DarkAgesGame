# Population Growth Simulation — Design Document

This file documents the math used in `simulation.py`, how it differs from the JS source, and how the final values should be mapped back into the JavaScript game.

The JS source is always the ground truth. This simulation is exploratory — the goal is to find parameter values that feel right, then port them back.

---

## JS Baseline (source of truth)

From [`src/game_logic/events.js` — `Pestilence.getBonuses()`](../../../src/game_logic/events.js):

### Health damage
```
severityScale = [0.6, 1.0, 1.6][severity-1]
successNumber = successToNumber(roll, majorModifier=2)  → {-3, -1, 1, 3}
healthDamage = clamp(0.07 × (2 - 0.7 × successNumber) × severityScale, 0.05, 0.35)
HealthBonus applied: amount = 1 - healthDamage  (multiplication modifier on health target)
```

JS baseline results:
| Scenario | Damage | Modifier |
|---|---|---|
| Sev 1, major success | 0.050 | ×0.950 |
| Sev 1, major failure | 0.172 | ×0.828 |
| Sev 2, major success | 0.050 | ×0.950 |
| Sev 2, major failure | 0.287 | ×0.713 |
| Sev 3, major success | 0.050 | ×0.950 |
| Sev 3, major failure | 0.350 | ×0.650 |

### Event duration
```
durationScale = [0.5, 0.65, 0.85][severity-1]
duration = round(12 × durationScale)  → [6, 8, 10] ticks
```

---

## Simulation modifications

### 1. Health damage multiplier: ×1 → ×3

The JS formula produces very small health drops (max 0.35). With health trending slowly (downSpeed=0.15), this barely affects population over a single year. Multiplied by 3 to produce visible population effects.

```python
damage = 3.0 * 0.07 * (2.0 - 0.7 * success_number) * severity_scale
```

### 2. Damage cap: 0.35 → 1.0

Raised cap to allow severe outcomes. Cap is hard-limited to 1.0 because `healthDamage > 1.0` makes the health modifier `(1 - damage)` negative, which is nonsensical — health cannot go below 0.

### 3. Severity-based floor: flat 0.05 → `0.18 × severity`

In the JS baseline, all severities have the same major-success floor (0.05), making a great roll equally good regardless of severity. Added a severity-scaled floor so higher severity is always meaningfully worse even on a lucky roll.

```python
severity_floor = 0.18 * severity  # → {0.18, 0.36, 0.54}
damage = max(severity_floor, computed_damage)
```

### 4. Event duration: [6, 8, 10] → [5, 6, 7] ticks

Tightened the spread. Shorter durations mean health recovers faster after the event ends, making the 2yr/4yr heatmaps more interesting (recovery visible within the simulation window).

```python
duration_scale = [0.417, 0.5, 0.583][severity - 1]
duration = round(12 * duration_scale)  # → [5, 6, 7] ticks
```

### 5. Baseline health values extended: [0.3, 0.5, 0.7, 0.9] → [0.3, 0.5, 0.7, 0.9, 1.1, 1.3]

Added health > 1.0 to represent settlements with strong medicinal herb supply or health research bonuses. Health has no explicit max in the JS (`TrendingVariable` with no `max` prop set for health).

### 6. Health down-speed: 0.15 → 0.2

The JS `TrendingVariable` for health uses `downSpeed=0.15`. Raised to `0.2` in the simulation so health drops faster when a pestilence modifier is active, making the event's impact more visible within the 1–2 year simulation window.

```python
HEALTH_DOWN_SPEED = 0.2  # JS baseline: 0.15
```

JS mapping: if this feels right, change `downSpeed` in the `health` `TrendingVariable` constructor in `settlement.js` (around line 133).

### 7. Starting population: 37.65 → 100

The JS default scenario starts with `startingPopulation ≈ 37` (37 + 0.65 internal offset). Raised to `100` in the simulation so population deltas are large enough to read clearly on the plots without fractional rounding noise.

```python
STARTING_POPULATION = 100  # JS baseline: ~37.65
```

This is a simulation-only convenience change — it does not need to be ported to JS.

---

## Current simulation parameters

| Parameter | JS baseline | Simulation |
|---|---|---|
| Damage formula | `0.07 × (2 - 0.7×sn) × scale` | `3 × 0.07 × (2 - 0.7×sn) × scale` |
| Damage floor | 0.05 (all severities) | `0.18 × severity` → {0.18, 0.36, 0.54} |
| Damage cap | 0.35 | 1.0 |
| Duration | [6, 8, 10] ticks | [5, 6, 7] ticks |
| Health values | — | [0.3, 0.5, 0.7, 0.9, 1.1, 1.3] |
| Health down-speed | 0.15 | 0.2 |
| Starting population | ~37.65 | 100 |

Current scenario table:
| Scenario | Damage | Duration | Health modifier |
|---|---|---|---|
| Sev 1, major success | 0.180 | 5 | ×0.820 |
| Sev 1, major failure | 0.517 | 5 | ×0.483 |
| Sev 2, major success | 0.360 | 6 | ×0.640 |
| Sev 2, major failure | 0.861 | 6 | ×0.139 |
| Sev 3, major success | 0.540 | 7 | ×0.460 |
| Sev 3, major failure | 1.000 (capped) | 7 | ×0.000 |

---

## Mapping back to JavaScript

Once the simulation parameters feel right, here is how each change maps to the JS source in [`events.js`](../../../src/game_logic/events.js):

### Health damage formula
In `Pestilence.getBonuses()` (around line 593):
```js
// Current JS:
const healthDamage = Math.min(0.35, Math.max(0.05, 0.07 * (2 - 0.7 * successNumber) * severityScale));

// Proposed change — replace with:
const severityFloor = 0.18 * this.severity;  // {0.18, 0.36, 0.54}
const healthDamage = Math.min(1.0, Math.max(severityFloor, 3 * 0.07 * (2 - 0.7 * successNumber) * severityScale));
```

Note: the `HealthBonus` in `getBonuses()` applies `amount = 1 - healthDamage` as a **multiplication** modifier on `health` (via `SimpleSettlementModifier` with default type `multiplication`). This is a permanent modifier for the event duration — it is removed when the event ends and health trends back up naturally.

### Event duration
In `Pestilence.getBonuses()` (around line 596):
```js
// Current JS:
const durationScale = [0.5, 0.65, 0.85][this.severity - 1];

// Proposed change:
const durationScale = [0.417, 0.5, 0.583][this.severity - 1];
// → durations [5, 6, 7] ticks instead of [6, 8, 10]
```

### What does NOT need to change in JS
- `populationSizeGrowth`, `populationSizeDecline`, `populationSizeChange` — these are unchanged; the simulation uses the exact JS formulas
- `immigrationFactor`, homelessness — held at defaults in simulation, unchanged in JS
- The `HealthBonus` class itself — no changes needed, just the `amount` value passed to it

### Health down-speed (optional JS change)
If the faster health drop feels right in playtesting, change `downSpeed` in the `health` `TrendingVariable` constructor in `settlement.js` (around line 133):
```js
// Current JS:
this.health = new TrendingVariable({ ..., upSpeed: 0.05, downSpeed: 0.15, ... });

// Proposed change:
this.health = new TrendingVariable({ ..., upSpeed: 0.05, downSpeed: 0.2, ... });
```

### Starting population (simulation-only)
`STARTING_POPULATION = 100` is a simulation convenience — the JS default scenario starts at ~37.65. No JS change needed.

### Important note on health permanence
The developer has noted (in `knowledge.md`) that the health penalty from pestilence **should NOT be temporary** — it is currently implemented as a `HealthBonus` (permanent for event duration) not a `TemporaryHealthBonus`. This is correct behaviour. The simulation models this accurately: health modifier is active for `event_duration` ticks, then removed, and health trends back up at `upSpeed=0.05` per tick.
