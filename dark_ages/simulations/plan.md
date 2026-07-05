# Simulations — Plan

## Goal

Port the JavaScript `variable/` subsystem to Python so we can run simulations, plot variable behaviour over time, and do data-science-style analysis without needing a browser or React.

The JS game logic is the source of truth. The Python code is a faithful translation for simulation/analysis purposes only — it does not replace the JS.

---

## Folder Structure

```
dark_ages/simulations/
  dark_ages_sim/          # Python package — the ported variable system
    __init__.py
    modifier.py           # AbstractModifier, UnaryModifier, VariableModifier + type constants
    variable.py           # Variable base class
    cumulator.py          # Cumulator (accumulates over timer ticks)
    trending_variable.py  # TrendingVariable (smooth interpolation toward target)
    aggregator.py         # AggregatorModifier
    list_agg_modifier.py  # ListAggModifier
    sum_agg.py            # SumAggModifier
  tests/
    __init__.py
    test_variable.py      # Unit tests mirroring variable.test.js (all 132 tests)
  notebooks/              # Jupyter-style scripts for plotting / simulation
    (empty for now — added as needed)
  plan.md                 # This file
  knowledge.md            # AI assistant notes for this folder
  pyproject.toml          # uv project config (pytest, matplotlib, numpy)
  main.py                 # Entry point / scratch pad
```

---

## Translation Decisions

### What is kept

- All core logic: `Variable`, `VariableModifier`, `UnaryModifier`, `Cumulator`, `TrendingVariable`, `AggregatorModifier`, `ListAggModifier`, `SumAggModifier`
- All modifier types: `addition`, `subtraction`, `multiplication`, `division`, `exponentiation`, `invLogit`, `scaledAddition`, `scaledMultiplication`, `min`, `max`, `minBase`, `roundTo`, `castInt`
- Priority ordering (addition=1, subtraction=2, multiplication=3, division=4, exponentiation=5)
- Epsilon check in `recalculate` (abs change > 1e-8 AND relative change > 2e-5)
- Depth guard (currentDepth < 2 prevents infinite recursion)
- `Cumulator.aggregate()` fix: applies modifiers to baseValue directly (without clamping) to compute `excessAmount`
- `TrendingVariable` up/down speed asymmetry, `forceResetTrend`, `smallestTrend` snap

### What is dropped (React/browser-only)

- `VariableComponent`, `CumulatorComponent`, `TrendingVariableComponent` — React UI, not needed
- `makeTextFile` — browser Blob URL, not needed
- `Variable.logging` / `Variable.logText` — debug logging, not needed for simulation
- `Logger.setInspect` calls — debug inspector, not needed
- `visualAlerts` — UI-only feature

### Python-specific choices

- Use `dataclasses` or plain `__init__` — plain `__init__` to stay close to the JS
- Subscriptions are `list[dict]` with `callback` and `priority` keys, same as JS
- `WeakKeyDictionary` for `_subscription_sources` (equivalent to JS `WeakMap`)
- `math.log`, `math.inf` for invLogit
- `round_number(x, dp)` utility mirrors JS `roundNumber`
- No `debugger` statements — replace with `raise ValueError`
- Timer is a plain `Variable` in tests (same pattern as JS tests)

---

## Test Plan

Tests live in `tests/test_variable.py` and mirror `variable/variable.test.js` exactly:

| JS suite | Python suite |
|----------|-------------|
| `Variable — basic behaviour` | `TestVariableBasic` |
| `Variable — subscribe / unsubscribe` | `TestVariableSubscriptions` |
| `Variable — addModifier / removeModifier` | `TestVariableModifiers` |
| `VariableModifier — all modifier types` | `TestVariableModifierTypes` |
| `VariableModifier — priority ordering` | `TestVariableModifierPriority` |
| `VariableModifier — reactive updates` | `TestVariableModifierReactive` |
| `UnaryModifier — castInt` | `TestUnaryModifier` |
| `Cumulator` | `TestCumulator` |
| `TrendingVariable` | `TestTrendingVariable` |
| `SumAggModifier` | `TestSumAggModifier` |
| `Variable — min/max bounds react to changes` | `TestVariableMinMax` |
| `AggregatorModifier` | `TestAggregatorModifier` |
| `ListAggModifier` | `TestListAggModifier` |
| `SumAggModifier — extended` | `TestSumAggModifierExtended` |

Run tests with:
```sh
cd dark_ages/simulations && uv run pytest tests/ -v
```

---

## Future Simulation Ideas (not implemented yet)

- **Happiness/health convergence plots**: given a set of modifiers, how many ticks until `TrendingVariable` reaches within 1% of target?
- **Cumulator overflow analysis**: at what production rate does a resource storage overflow? Plot `excessAmount` over time.
- **Modifier sensitivity analysis**: vary one modifier value, plot the effect on a downstream variable.
- **Population growth curves**: simulate `populationSizeChange` over N ticks with different health/happiness inputs.
- **Balance testing**: set up a full settlement-like variable graph and run it for 100 ticks, checking that happiness/health stay in reasonable bounds.
