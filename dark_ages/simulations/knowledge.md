# Dark Ages Simulations

Python simulation and analysis environment for the Dark Ages game. A faithful port of the JavaScript `variable/` subsystem, used for running simulations, plotting variable behaviour, and doing data-science-style analysis without a browser.

## Instructions for AI Assistants

> **Read this before making any changes.**
>
> - **Always update all relevant knowledge.md files** when you make changes, add features, or fix bugs.
> - **Do not make game design decisions without asking.** If unsure whether something is a feature or a bug, ask. Lean towards asking rather than assuming. Ask in the chat, or by giving a .md design document to read, but never by making edits for the developer to check.
> - **Bugs may be fixed without confirmation**, but if you are unsure whether something is intentional, ask first.
> - **The JS game logic is the source of truth.** This Python code is a translation for simulation/analysis only. If the JS and Python diverge, the JS wins. Known bugs in the JS (e.g. `useModifiers=False` in `SumAggModifier`) are ported faithfully and documented.
> - **Do not assume the developer will catch mistakes in your edits.** Be conservative and explicit.

There are knowledge.md files at most levels of the repo. Always update all relevant ones when making changes.

## Package Manager

This project uses **uv**. Always use `uv` commands, never `pip` or `python` directly.

```sh
# Install dependencies
cd dark_ages/simulations && uv add <package>

# Run tests
cd dark_ages/simulations && uv run pytest tests/ -v

# Run a script
cd dark_ages/simulations && uv run python main.py
```

## Repository Structure

```
dark_ages/simulations/
  dark_ages_sim/              # Python package — the ported variable system
    __init__.py               # Re-exports all public classes and constants
    modifier.py               # AbstractModifier, UnaryModifier, VariableModifier + type constants
    variable.py               # Variable base class
    cumulator.py              # Cumulator (accumulates over timer ticks)
    trending_variable.py      # TrendingVariable (smooth interpolation toward target)
    aggregator.py             # AggregatorModifier
    list_agg_modifier.py      # ListAggModifier
    sum_agg.py                # SumAggModifier
  tests/
    __init__.py
    test_variable.py          # 79 unit tests mirroring variable/variable.test.js exactly
  notebooks/                  # Plotting scripts — each simulation in its own subfolder
    population_growth/        # Population growth simulation
      simulation.py           # Main script — run with: uv run python notebooks/population_growth/simulation.py
      changes.md              # Log of all math modifications made vs JS baseline
  plan.md                     # Design document: what was built and why
  knowledge.md                # This file
  pyproject.toml              # uv project config (pytest, matplotlib, numpy)
  main.py                     # Entry point / scratch pad
```

## Running Tests

```sh
cd dark_ages/simulations && uv run pytest tests/ -v
```

All 79 tests pass. Test suites mirror `variable/variable.test.js`:

| Suite | Tests |
|-------|-------|
| `TestVariableBasic` | currentValue, baseValue, setNewBaseValue, epsilon guard, depth guard |
| `TestVariableSubscriptions` | subscribe/unsubscribe, self-removing, priority ordering |
| `TestVariableModifiers` | addModifier/removeModifier, cleanup |
| `TestVariableModifierTypes` | all 13 modifier types |
| `TestVariableModifierPriority` | addition before multiplication, customPriority override |
| `TestVariableModifierReactive` | changing inner variable propagates to parent |
| `TestUnaryModifier` | castInt truncation, missing customPriority throws |
| `TestCumulator` | timer required, aggregate() banks value, expectedChange, excessAmount fix |
| `TestTrendingVariable` | required props, trends up/down, snaps, forceResetTrend, trendingChange |
| `TestSumAggModifier` | key path navigation, empty list, reactive updates |
| `TestVariableMinMax` | clamping at construction, lowering max, raising min |
| `TestAggregatorModifier` | throws on missing props, aggregate() callback, modifiers result |
| `TestListAggModifier` | throws on wrong keys/list size, key path navigation, non-Variable throws |
| `TestSumAggModifierExtended` | useModifiers=True default, reactive, useModifiers=False known bug |

## Architecture

### Python vs JS differences

| Concern | JS | Python |
|---------|-----|--------|
| Naming | camelCase | snake_case |
| Subscriptions | `{callback, priority}` array | same structure |
| WeakMap | `WeakMap` | `WeakKeyDictionary` |
| React components | `VariableComponent` etc. | **not ported** (UI only) |
| `makeTextFile` | browser Blob URL | **not ported** |
| `Variable.logging` | debug log accumulator | **not ported** |
| `Logger.setInspect` | debug inspector | **not ported** |
| `visualAlerts` | UI-only feature | **not ported** |

### Key implementation notes

- **`TrendingVariable` init order**: subclass fields (`trending_round_to`, `smallest_trend`, etc.) must be set *before* calling `super().__init__()` because `super().__init__()` calls `recalculate()` → `trend()`. The constructor validates and stores all fields first, then calls `super().__init__()`.

- **`min`/`max`/`minBase`/`roundTo`/`invLogit` priorities**: these types are NOT in the `PRIORITY` map (same as JS). They require `customPriority` to be set explicitly. Omitting it raises `ValueError`. In tests, always pass `customPriority=6` (or any value) for these types.

- **`SumAggModifier` with `useModifiers=False`**: known broken path — returns `{value, text}` but `aggregate()` reads `result["explanation"]` (KeyError). Documented and tested as a known bug. The JS no longer has this option (removed 2026-12-17, it was unused); the Python port still has it.

- **`Cumulator.excess_amount`**: computed by applying all modifiers to `base_value` directly (without min/max clamping) to get the true uncapped value. This is the fix for the JS bug where `excessAmount` was always 0 when storage was full.

## Notebooks

Each simulation lives in its own subfolder under `notebooks/`. The subfolder contains:
- `simulation.py` — the main script
- `changes.md` — a log of all deliberate math modifications vs the JS baseline

**Convention:** run scripts from `dark_ages/simulations/` so that relative paths like `notebooks/<name>/output.png` resolve correctly.

### `notebooks/population_growth/`

Simulates population delta over 1, 2, and 4 years following a pestilence event, across different baseline health values and pestilence outcomes.

**Run:**
```sh
cd dark_ages/simulations && uv run python notebooks/population_growth/simulation.py
```

**What it models (directly from JS source):**
- `populationSizeChange = immigrationFactor × (1 + growth) - decline`
- `growth` (base 0.00035/tick) scaled by two `scaledMultiplication` modifiers on `health`
- `decline` (base 0.00005/tick) with "Poor Health" and "Catastrophic Health" `scaledAddition` terms on `unhealth`
- `health` as a `TrendingVariable` (upSpeed=0.05, downSpeed=0.15)
- Pestilence `HealthBonus` as a multiplication modifier on health's target for the event duration

**Defaults held fixed:** `immigrationFactor=1.0`, `homelessness=0.0`, `startingPopulation=37`

**Scenarios:** No pestilence + 6 pestilence outcomes (severity 1/2/3 × major success/major failure roll)

**Math modifications vs JS baseline:** see `notebooks/population_growth/changes.md` for full log. Current state: ×3 damage multiplier, cap 1.0, severity-based floor (0.08/0.16/0.24), durations [5,7,9] ticks, health values [0.3, 0.5, 0.7, 0.9, 1.1, 1.3].

**Outputs (saved to `notebooks/population_growth/`):**
- `population_growth_by_scenario.png` — pop delta over 2 years, one subplot per scenario, lines = baseline health
- `population_growth_heatmap_1yr.png` — pop delta after 1 year as a heatmap (scenario × baseline health)
- `population_growth_heatmap_2yr.png` — pop delta after 2 years as a heatmap
- `population_growth_heatmap_4yr.png` — pop delta after 4 years as a heatmap
- `health_trajectory.png` — health over 2 years, one subplot per baseline health, lines = scenarios
- `population_growth_by_health.png` — pop delta over 2 years, one subplot per baseline health, lines = scenarios

**Note:** Does NOT use the `dark_ages_sim` Variable system — implements math directly as pure Python. The population mechanics use `scaledMultiplication`/`scaledAddition` modifier types not yet ported to the Python sim package.

---

## Adding New Simulations

Create a new subfolder under `notebooks/` with `simulation.py` and `changes.md`. Import from `dark_ages_sim` if using the variable system:

```python
from dark_ages_sim import Variable, VariableModifier, Cumulator, ADDITION

timer = Variable({"name": "timer", "startingValue": 0})
food = Cumulator({
    "name": "food", "startingValue": 10, "timer": timer,
    "modifiers": [VariableModifier({"startingValue": 2, "type": ADDITION})],
})

history = []
for tick in range(20):
    timer.set_new_base_value(tick + 1, f"tick {tick + 1}")
    history.append(food.current_value)

import matplotlib.pyplot as plt
plt.plot(history)
plt.title("Food over time")
plt.show()
```

## Known Issues / Limitations

- No serialization/deserialization (save/load) — not needed for simulation
- No `Timer` class with `setInterval` — use a plain `Variable` as the timer and call `set_new_base_value` manually to advance ticks
- `AggregatorModifier.resubscribeToVariables` has the same subscription-accumulation bug as the JS (old subscriptions not fully cleaned up). This is a known JS bug ported faithfully.
