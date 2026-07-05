"""
simulation.py — Simulate population delta over one year (12 ticks)
following a pestilence event (or no event).

Run with:
    cd dark_ages/simulations && uv run python notebooks/population_growth/simulation.py

=== What this simulates ===

Population growth chain (from settlement.js):
    populationSizeChange = immigrationFactor * (1 + growth) - decline
    populationSizeInternal[t+1] = populationSizeInternal[t] * populationSizeChange

    growth (base 0.00035/tick):
        × scaledMultiplication(health, bias=1.0, scale=0.75, exp=1.5)
        × scaledMultiplication(health, bias=0.0, scale=1.0,  exp=0.3)

    decline (base 0.00005/tick):
        + scaledAddition(unhealth, offset=0.267, scale=0.25*maxDecline/(1-0.4), exp=2)  "Poor Health"
        + scaledAddition(unhealth, offset=0.4,   scale=maxDecline/(1-0.4),       exp=3)  "Catastrophic Health"
        (homelessness term omitted — set to 0 as a default)

    health is a TrendingVariable (upSpeed=0.05, downSpeed=0.2 [JS: 0.15], smallestTrend=0.009).
    Pestilence applies a multiplication modifier to health's target for the event duration,
    then removes it. Health then trends back up.

=== Variables held at defaults ===
    immigrationFactor = 1.0  (not yet implemented in game)
    homelessness = 0.0       (assume fully housed)
    startingPopulation = 100 (JS default ~37.65 — raised for plot readability)

=== JS baseline Pestilence parameters (before simulation modifications) ===
    Severity 1 (mild):     healthDamage in [0.05, 0.172], duration 6 ticks
    Severity 2 (moderate): healthDamage in [0.05, 0.287], duration 8 ticks
    Severity 3 (severe):   healthDamage in [0.05, 0.350], duration 10 ticks

    healthDamage formula (from events.js getBonuses()):
        severityScale = [0.6, 1.0, 1.6][severity-1]
        successNumber = successToNumber(roll, majorModifier=2)  → {-3, -1, 1, 3}
        healthDamage = clamp(0.07 * (2 - 0.7 * successNumber) * severityScale, 0.05, 0.35)

=== Simulation modifications (see changes.md for full rationale) ===
    - Damage multiplier ×3 (JS: ×1)
    - Damage floor = 0.18 × severity (JS: flat 0.05)
    - Damage cap = 1.0 (JS: 0.35)
    - Duration [5, 6, 7] ticks (JS: [6, 8, 10])
    - Health down-speed = 0.2 (JS: 0.15)
    - Starting population = 100 (JS: ~37.65)

=== Health values ===
    We vary the baseline health (before pestilence) across:
        health = 0.3, 0.5, 0.7, 0.9, 1.1, 1.3
    to show how a settlement in poor vs good health responds differently.
    Health > 1.0 is valid in JS (TrendingVariable has no explicit max for health).
"""

import math
import matplotlib
matplotlib.use("Agg")  # headless backend — saves to file instead of opening a window
import matplotlib.pyplot as plt
import matplotlib.gridspec as gridspec
import numpy as np

# ---------------------------------------------------------------------------
# Constants (from settlement.js)
# ---------------------------------------------------------------------------

DAYS_IN_YEAR = 12  # one "year" = 12 ticks

BASE_GROWTH = 0.00035   # populationSizeGrowth base value
BASE_DECLINE = 0.00005  # populationSizeDecline base value
MAX_POP_DECLINE = 0.15  # maxPopSizeDecline
HEALTH_OFFSET = 0.4     # healthOffset

IMMIGRATION_FACTOR = 1.0  # not yet implemented
HOMELESSNESS = 0.0        # assume fully housed

# TrendingVariable params for health (from settlement.js)
HEALTH_UP_SPEED = 0.05
HEALTH_DOWN_SPEED = 0.2
HEALTH_SMALLEST_TREND = 0.009
HEALTH_ROUND_TO = 3

STARTING_POPULATION = 100  # JS default ~37.65 — raised for plot readability (simulation only)


# ---------------------------------------------------------------------------
# Helper: scaledMultiplication modifier
# result = bias + scale * x^exponent
# Applied as a multiplication modifier to the variable.
# ---------------------------------------------------------------------------

def scaled_multiplication(x: float, bias: float, scale: float, exponent: float) -> float:
    """
    Mirrors JS scaledMultiplication:
        result = bias + scale * x^exponent
    Applied as a multiplication modifier (i.e. variable *= result).
    """
    return bias + scale * (x ** exponent)


def scaled_addition(x: float, offset: float, bias: float, scale: float, exponent: float) -> float:
    """
    Mirrors JS scaledAddition:
        if x > offset: result = bias + scale * (x - offset)^exponent
        else: result = 0
    Applied as an addition modifier (i.e. variable += result).
    """
    if x <= offset:
        return 0.0
    return bias + scale * ((x - offset) ** exponent)


# ---------------------------------------------------------------------------
# Core population mechanics
# ---------------------------------------------------------------------------

def compute_growth(health: float) -> float:
    """
    populationSizeGrowth with health modifiers.
    From settlement.js lines 138-139:
        growth *= scaledMultiplication(health, bias=1.0, scale=0.75, exp=1.5)
        growth *= scaledMultiplication(health, bias=0.0, scale=1.0,  exp=0.3)
    """
    g = BASE_GROWTH
    g *= scaled_multiplication(health, bias=1.0, scale=0.75, exponent=1.5)
    g *= scaled_multiplication(health, bias=0.0, scale=1.0,  exponent=0.3)
    return g


def compute_decline(health: float, homelessness: float = 0.0) -> float:
    """
    populationSizeDecline with health and homelessness modifiers.
    From settlement.js lines 142-144:
        unhealth = max(0, 1 - health)
        decline += scaledAddition(unhealth, offset=healthOffset*0.66, scale=0.25*maxDecline/(1-healthOffset), exp=2)  "Poor Health"
        decline += scaledAddition(unhealth, offset=healthOffset,      scale=maxDecline/(1-healthOffset),       exp=3)  "Catastrophic Health"
        decline += scaledAddition(homelessness, offset=0, scale=0.05, exp=1.2)  "Homelessness"
    """
    unhealth = max(0.0, 1.0 - health)
    d = BASE_DECLINE

    # "Poor Health" term
    poor_health_offset = HEALTH_OFFSET * 0.66  # ≈ 0.264 (JS uses 0.267 in comment, 0.4*0.66=0.264)
    poor_health_scale = 0.25 * MAX_POP_DECLINE / (1.0 - HEALTH_OFFSET)
    d += scaled_addition(unhealth, offset=poor_health_offset, bias=0.0,
                         scale=poor_health_scale, exponent=2)

    # "Catastrophic Health" term
    catastrophic_scale = MAX_POP_DECLINE / (1.0 - HEALTH_OFFSET)
    d += scaled_addition(unhealth, offset=HEALTH_OFFSET, bias=0.0,
                         scale=catastrophic_scale, exponent=3)

    # Homelessness term
    d += scaled_addition(homelessness, offset=0.0, bias=0.0, scale=0.05, exponent=1.2)

    return d


def compute_pop_size_change(health: float, homelessness: float = 0.0) -> float:
    """
    populationSizeChange = immigrationFactor * (1 + growth) - decline
    """
    growth = compute_growth(health)
    decline = compute_decline(health, homelessness)
    return IMMIGRATION_FACTOR * (1.0 + growth) - decline


# ---------------------------------------------------------------------------
# TrendingVariable simulation
# ---------------------------------------------------------------------------

def round_number(x: float, dp: int) -> float:
    return round(x, dp)


def trend_step(current_value: float, trending_value_at_turn_start: float,
               target: float,
               up_speed: float, down_speed: float,
               smallest_trend: float, round_to: int) -> tuple[float, float]:
    """
    One tick of TrendingVariable.trend().
    Returns (new_current_value, new_trending_value_at_turn_start).

    The JS logic (trendingVariable.js):
        currentlyTrendingTo = round(target, trendingRoundTo)
        if target < trendingValueAtTurnStart: speed = downSpeed
        elif target > trendingValueAtTurnStart: speed = upSpeed
        else: speed = 1
        currentValue = speed * target + (1-speed) * trendingValueAtTurnStart
        if |currentValue - target| < smallestTrend: currentValue = target
        trendingValueAtTurnStart = currentValue  (stored at start of NEXT tick)
    """
    target_rounded = round_number(target, round_to)

    if target_rounded < trending_value_at_turn_start:
        speed = down_speed
    elif target_rounded > trending_value_at_turn_start:
        speed = up_speed
    else:
        speed = 1.0

    new_val = speed * target_rounded + (1.0 - speed) * trending_value_at_turn_start
    new_val = round_number(new_val, round_to)

    if abs(new_val - target_rounded) < smallest_trend:
        new_val = target_rounded

    return new_val


# ---------------------------------------------------------------------------
# Pestilence health damage calculation
# ---------------------------------------------------------------------------

def pestilence_health_damage(severity: int, success_number: float) -> float:
    """
    Modified from events.js Pestilence.getBonuses() for this simulation (×3 damage):
        severityScale = [0.6, 1.0, 1.6][severity-1]
        healthDamage = clamp(3 * 0.07 * (2 - 0.7 * successNumber) * severityScale, severityFloor, 1.0)

    successNumber: successToNumber(roll, majorModifier=2) → {-3, -1, 1, 3}

    Cap is 1.0: damage > 1.0 makes the health modifier (1 - damage) negative, which is nonsensical.

    Severity-based floor:
        severity 1 → floor = 0.18
        severity 2 → floor = 0.36
        severity 3 → floor = 0.54
    Ensures major success is still punishing and scales with severity.
    See changes.md for full rationale and JS mapping.
    """
    severity_scale = [0.6, 1.0, 1.6][severity - 1]
    severity_floor = 0.18 * severity  # 0.18, 0.36, 0.54
    damage = 3.0 * 0.07 * (2.0 - 0.7 * success_number) * severity_scale
    return min(1.0, max(severity_floor, damage))


def pestilence_duration(severity: int) -> int:
    """
    Modified from events.js Pestilence.getBonuses():
        JS original: durationScale = [0.5, 0.65, 0.85] → durations [6, 8, 10] ticks
        Simulation:  durationScale = [0.417, 0.5, 0.583] → durations [5, 6, 7] ticks
    """
    duration_scale = [0.417, 0.5, 0.583][severity - 1]
    return round(DAYS_IN_YEAR * duration_scale)


# ---------------------------------------------------------------------------
# Simulation runner
# ---------------------------------------------------------------------------

def simulate_year(
    baseline_health: float,
    health_modifier: float = 1.0,   # multiplication modifier on health target (1.0 = no event)
    event_duration: int = 0,        # how many ticks the modifier lasts
    n_ticks: int = DAYS_IN_YEAR * 2,  # simulate 2 years to see recovery
    starting_population: float = STARTING_POPULATION,
) -> dict:
    """
    Simulate population over n_ticks.

    health_modifier: the HealthBonus amount (e.g. 1 - healthDamage).
        Applied as a multiplication modifier to health's target for event_duration ticks.
        After event_duration ticks, the modifier is removed.

    Returns dict with:
        ticks: list of tick indices
        population: list of population (castInt of internal)
        health: list of health values
        pop_change: list of populationSizeChange values
        pop_delta: list of (population[t] - population[0]) — cumulative delta from start
    """
    # Health is a TrendingVariable. We simulate it manually.
    # The "target" of health is baseline_health (from rationing/food/coal etc.)
    # plus any active modifier.
    health_target_base = baseline_health

    # Initial state: health has been force-reset to baseline (as in game construction)
    health_current = baseline_health
    health_at_turn_start = baseline_health

    pop_internal = starting_population

    ticks = []
    populations = []
    health_values = []
    pop_changes = []

    for tick in range(n_ticks):
        # --- Determine health target this tick ---
        # The HealthBonus is a multiplication modifier on health's target.
        # health target = health_target_base * health_modifier (if event active)
        if tick < event_duration:
            active_modifier = health_modifier
        else:
            active_modifier = 1.0
        # Clamp to 0: health can't go below 0 (TrendingVariable has min=0 in JS for happiness;
        # health has no explicit min but negative health is nonsensical).
        health_target = max(0.0, health_target_base * active_modifier)

        # --- TrendingVariable: store current value, then trend toward target ---
        # storeCurrentValue() sets trendingValueAtTurnStart = currentValue, then recalculates
        health_at_turn_start = health_current
        health_current = trend_step(
            current_value=health_current,
            trending_value_at_turn_start=health_at_turn_start,
            target=health_target,
            up_speed=HEALTH_UP_SPEED,
            down_speed=HEALTH_DOWN_SPEED,
            smallest_trend=HEALTH_SMALLEST_TREND,
            round_to=HEALTH_ROUND_TO,
        )

        # --- Population mechanics ---
        pop_change = compute_pop_size_change(health_current, HOMELESSNESS)
        pop_internal = round(pop_internal * pop_change, 4)
        pop_external = int(pop_internal)

        ticks.append(tick)
        populations.append(pop_external)
        health_values.append(health_current)
        pop_changes.append(pop_change)

    pop_delta = [p - populations[0] for p in populations]

    return {
        "ticks": ticks,
        "population": populations,
        "health": health_values,
        "pop_change": pop_changes,
        "pop_delta": pop_delta,
    }


# ---------------------------------------------------------------------------
# Define scenarios
# ---------------------------------------------------------------------------

# successToNumber(roll, majorModifier=2): majorSuccess=1+2=3, success=1, failure=-1, majorFailure=-1-2=-3
SUCCESS_NUMBERS = {
    "major success": 3,
    "major failure": -3,
}

PESTILENCE_SCENARIOS = []
for sev in [1, 2, 3]:
    sev_label = ["mild", "moderate", "severe"][sev - 1]
    for roll_name, sn in SUCCESS_NUMBERS.items():
        damage = pestilence_health_damage(sev, sn)
        duration = pestilence_duration(sev)
        PESTILENCE_SCENARIOS.append({
            "label": f"Sev {sev} ({sev_label}), {roll_name}",
            "severity": sev,
            "roll": roll_name,
            "health_modifier": 1.0 - damage,
            "event_duration": duration,
            "health_damage": damage,
            "duration": duration,
        })

# No pestilence baseline
NO_PESTILENCE = {
    "label": "No pestilence",
    "health_modifier": 1.0,
    "event_duration": 0,
    "health_damage": 0.0,
    "duration": 0,
}

BASELINE_HEALTHS = [0.3, 0.5, 0.7, 0.9, 1.1, 1.3]
HEALTH_COLORS = {0.3: "#d62728", 0.5: "#ff7f0e", 0.7: "#2ca02c", 0.9: "#1f77b4",
                 1.1: "#9467bd", 1.3: "#8c564b"}

N_TICKS = DAYS_IN_YEAR * 2  # 2 years


# ---------------------------------------------------------------------------
# Print summary table
# ---------------------------------------------------------------------------

print("=" * 70)
print("PESTILENCE SCENARIO PARAMETERS")
print("=" * 70)
print(f"{'Scenario':<45} {'Damage':>8} {'Duration':>10} {'Modifier':>10}")
print("-" * 70)
for sc in PESTILENCE_SCENARIOS:
    print(f"{sc['label']:<45} {sc['health_damage']:>8.3f} {sc['duration']:>10} {sc['health_modifier']:>10.3f}")
print()

print("=" * 70)
print("POPULATION DELTA AFTER 1 YEAR (tick 11), baseline health = 0.7")
print("=" * 70)
print(f"{'Scenario':<45} {'Pop delta':>10} {'Health at t=11':>15}")
print("-" * 70)
bh = 0.7
for sc in [NO_PESTILENCE] + PESTILENCE_SCENARIOS:
    result = simulate_year(
        baseline_health=bh,
        health_modifier=sc["health_modifier"],
        event_duration=sc["event_duration"],
        n_ticks=DAYS_IN_YEAR,
    )
    delta = result["pop_delta"][-1]
    health_end = result["health"][-1]
    print(f"{sc['label']:<45} {delta:>+10} {health_end:>15.3f}")
print()


# ---------------------------------------------------------------------------
# Plot 1: Population delta over 2 years — one subplot per pestilence scenario
#         Lines = different baseline health values
# ---------------------------------------------------------------------------

all_scenarios = [NO_PESTILENCE] + PESTILENCE_SCENARIOS
n_scenarios = len(all_scenarios)
ncols = 4
nrows = math.ceil(n_scenarios / ncols)

fig1, axes1 = plt.subplots(nrows, ncols, figsize=(18, nrows * 4), sharey=False)
axes1_flat = axes1.flatten() if nrows > 1 else axes1

for ax_idx, sc in enumerate(all_scenarios):
    ax = axes1_flat[ax_idx]
    for bh in BASELINE_HEALTHS:
        result = simulate_year(
            baseline_health=bh,
            health_modifier=sc["health_modifier"],
            event_duration=sc["event_duration"],
            n_ticks=N_TICKS,
        )
        ax.plot(result["ticks"], result["pop_delta"],
                color=HEALTH_COLORS[bh], label=f"health={bh}", linewidth=1.8)

    # Mark end of event
    if sc["event_duration"] > 0:
        ax.axvline(x=sc["event_duration"] - 1, color="gray", linestyle="--",
                   linewidth=1, alpha=0.7, label=f"event ends (t={sc['event_duration']-1})")

    # Mark year boundary
    ax.axvline(x=DAYS_IN_YEAR - 1, color="black", linestyle=":", linewidth=1, alpha=0.5)
    ax.axhline(y=0, color="black", linewidth=0.5, alpha=0.4)

    ax.set_title(sc["label"], fontsize=9, fontweight="bold")
    ax.set_xlabel("Tick", fontsize=8)
    ax.set_ylabel("Population delta", fontsize=8)
    ax.tick_params(labelsize=7)
    if ax_idx == 0:
        ax.legend(fontsize=7, loc="lower right")

# Hide unused axes
for ax_idx in range(n_scenarios, len(axes1_flat)):
    axes1_flat[ax_idx].set_visible(False)

fig1.suptitle(
    "Population delta over 2 years — by pestilence scenario\n"
    "(lines = baseline health; dashed = event end; dotted = year 1 end)",
    fontsize=11, fontweight="bold", y=1.01
)
fig1.tight_layout()
fig1.savefig("notebooks/population_growth/population_growth_by_scenario.png", dpi=120, bbox_inches="tight")
print("Saved: notebooks/population_growth/population_growth_by_scenario.png")


# ---------------------------------------------------------------------------
# Plot 2a: Population delta at end of year 1 — heatmap
#          X = baseline health, Y = scenario
# ---------------------------------------------------------------------------

scenario_labels = [sc["label"] for sc in all_scenarios]
delta_matrix = np.zeros((len(all_scenarios), len(BASELINE_HEALTHS)))

for i, sc in enumerate(all_scenarios):
    for j, bh in enumerate(BASELINE_HEALTHS):
        result = simulate_year(
            baseline_health=bh,
            health_modifier=sc["health_modifier"],
            event_duration=sc["event_duration"],
            n_ticks=DAYS_IN_YEAR,
        )
        delta_matrix[i, j] = result["pop_delta"][-1]

fig2, ax2 = plt.subplots(figsize=(9, 7))
im = ax2.imshow(delta_matrix, aspect="auto", cmap="RdYlGn",
                vmin=delta_matrix.min(), vmax=delta_matrix.max())
ax2.set_xticks(range(len(BASELINE_HEALTHS)))
ax2.set_xticklabels([f"health={bh}" for bh in BASELINE_HEALTHS], fontsize=9)
ax2.set_yticks(range(len(scenario_labels)))
ax2.set_yticklabels(scenario_labels, fontsize=8)
ax2.set_title(f"Population delta after 1 year (12 ticks)\nstarting population = {STARTING_POPULATION}",
              fontsize=10, fontweight="bold")
plt.colorbar(im, ax=ax2, label="Population delta")

# Annotate cells
for i in range(len(all_scenarios)):
    for j in range(len(BASELINE_HEALTHS)):
        val = delta_matrix[i, j]
        ax2.text(j, i, f"{val:+.0f}", ha="center", va="center",
                 fontsize=8, color="black" if abs(val) < 0.6 * abs(delta_matrix).max() else "white")

fig2.tight_layout()
fig2.savefig("notebooks/population_growth/population_growth_heatmap_1yr.png", dpi=120, bbox_inches="tight")
print("Saved: notebooks/population_growth/population_growth_heatmap_1yr.png")


# ---------------------------------------------------------------------------
# Plot 2b: Population delta at end of year 2 — heatmap (24 ticks)
#          X = baseline health, Y = scenario
# ---------------------------------------------------------------------------

delta_matrix_2yr = np.zeros((len(all_scenarios), len(BASELINE_HEALTHS)))

for i, sc in enumerate(all_scenarios):
    for j, bh in enumerate(BASELINE_HEALTHS):
        result = simulate_year(
            baseline_health=bh,
            health_modifier=sc["health_modifier"],
            event_duration=sc["event_duration"],
            n_ticks=DAYS_IN_YEAR * 2,
        )
        delta_matrix_2yr[i, j] = result["pop_delta"][-1]

fig2b, ax2b = plt.subplots(figsize=(9, 7))
im2b = ax2b.imshow(delta_matrix_2yr, aspect="auto", cmap="RdYlGn",
                   vmin=delta_matrix_2yr.min(), vmax=delta_matrix_2yr.max())
ax2b.set_xticks(range(len(BASELINE_HEALTHS)))
ax2b.set_xticklabels([f"health={bh}" for bh in BASELINE_HEALTHS], fontsize=9)
ax2b.set_yticks(range(len(scenario_labels)))
ax2b.set_yticklabels(scenario_labels, fontsize=8)
ax2b.set_title(f"Population delta after 2 years (24 ticks)\nstarting population = {STARTING_POPULATION}",
               fontsize=10, fontweight="bold")
plt.colorbar(im2b, ax=ax2b, label="Population delta")

# Annotate cells
for i in range(len(all_scenarios)):
    for j in range(len(BASELINE_HEALTHS)):
        val = delta_matrix_2yr[i, j]
        ax2b.text(j, i, f"{val:+.0f}", ha="center", va="center",
                  fontsize=8, color="black" if abs(val) < 0.6 * abs(delta_matrix_2yr).max() else "white")

fig2b.tight_layout()
fig2b.savefig("notebooks/population_growth/population_growth_heatmap_2yr.png", dpi=120, bbox_inches="tight")
print("Saved: notebooks/population_growth/population_growth_heatmap_2yr.png")


# ---------------------------------------------------------------------------
# Plot 2c: Population delta at end of year 4 — heatmap (48 ticks)
#          X = baseline health, Y = scenario
# ---------------------------------------------------------------------------

delta_matrix_4yr = np.zeros((len(all_scenarios), len(BASELINE_HEALTHS)))

for i, sc in enumerate(all_scenarios):
    for j, bh in enumerate(BASELINE_HEALTHS):
        result = simulate_year(
            baseline_health=bh,
            health_modifier=sc["health_modifier"],
            event_duration=sc["event_duration"],
            n_ticks=DAYS_IN_YEAR * 4,
        )
        delta_matrix_4yr[i, j] = result["pop_delta"][-1]

fig2c, ax2c = plt.subplots(figsize=(9, 7))
im2c = ax2c.imshow(delta_matrix_4yr, aspect="auto", cmap="RdYlGn",
                   vmin=delta_matrix_4yr.min(), vmax=delta_matrix_4yr.max())
ax2c.set_xticks(range(len(BASELINE_HEALTHS)))
ax2c.set_xticklabels([f"health={bh}" for bh in BASELINE_HEALTHS], fontsize=9)
ax2c.set_yticks(range(len(scenario_labels)))
ax2c.set_yticklabels(scenario_labels, fontsize=8)
ax2c.set_title(f"Population delta after 4 years (48 ticks)\nstarting population = {STARTING_POPULATION}",
               fontsize=10, fontweight="bold")
plt.colorbar(im2c, ax=ax2c, label="Population delta")

# Annotate cells
for i in range(len(all_scenarios)):
    for j in range(len(BASELINE_HEALTHS)):
        val = delta_matrix_4yr[i, j]
        ax2c.text(j, i, f"{val:+.0f}", ha="center", va="center",
                  fontsize=8, color="black" if abs(val) < 0.6 * abs(delta_matrix_4yr).max() else "white")

fig2c.tight_layout()
fig2c.savefig("notebooks/population_growth/population_growth_heatmap_4yr.png", dpi=120, bbox_inches="tight")
print("Saved: notebooks/population_growth/population_growth_heatmap_4yr.png")


# ---------------------------------------------------------------------------
# Plot 3: Health trajectory over 2 years — one subplot per baseline health
#         Lines = different pestilence scenarios
# ---------------------------------------------------------------------------

SCENARIO_COLORS = plt.cm.tab10(np.linspace(0, 1, len(all_scenarios)))

fig3, axes3 = plt.subplots(2, 3, figsize=(18, 9), sharey=False)
axes3_flat = axes3.flatten()

for ax_idx, bh in enumerate(BASELINE_HEALTHS):
    ax = axes3_flat[ax_idx]
    for sc_idx, sc in enumerate(all_scenarios):
        result = simulate_year(
            baseline_health=bh,
            health_modifier=sc["health_modifier"],
            event_duration=sc["event_duration"],
            n_ticks=N_TICKS,
        )
        lw = 2.5 if sc["label"] == "No pestilence" else 1.2
        ls = "-" if sc["label"] == "No pestilence" else "--"
        ax.plot(result["ticks"], result["health"],
                color=SCENARIO_COLORS[sc_idx], label=sc["label"],
                linewidth=lw, linestyle=ls)

    ax.axvline(x=DAYS_IN_YEAR - 1, color="black", linestyle=":", linewidth=1, alpha=0.5)
    ax.set_title(f"Baseline health = {bh}", fontsize=10, fontweight="bold")
    ax.set_xlabel("Tick", fontsize=9)
    ax.set_ylabel("Health (TrendingVariable)", fontsize=9)
    ax.set_ylim(0, max(1.05, bh * 1.05))
    ax.tick_params(labelsize=8)
    if ax_idx == 0:
        ax.legend(fontsize=6.5, loc="lower right", ncol=2)

fig3.suptitle(
    "Health trajectory over 2 years — by baseline health\n"
    "(solid = no pestilence; dashed = pestilence scenarios; dotted = year 1 end)",
    fontsize=11, fontweight="bold"
)
fig3.tight_layout()
fig3.savefig("notebooks/population_growth/health_trajectory.png", dpi=120, bbox_inches="tight")
print("Saved: notebooks/population_growth/health_trajectory.png")


# ---------------------------------------------------------------------------
# Plot 4: Population delta over 2 years — one subplot per baseline health
#         Lines = different pestilence scenarios (overlaid)
# ---------------------------------------------------------------------------

fig4, axes4 = plt.subplots(2, 3, figsize=(18, 9), sharey=False)
axes4_flat = axes4.flatten()

for ax_idx, bh in enumerate(BASELINE_HEALTHS):
    ax = axes4_flat[ax_idx]
    for sc_idx, sc in enumerate(all_scenarios):
        result = simulate_year(
            baseline_health=bh,
            health_modifier=sc["health_modifier"],
            event_duration=sc["event_duration"],
            n_ticks=N_TICKS,
        )
        lw = 2.5 if sc["label"] == "No pestilence" else 1.2
        ls = "-" if sc["label"] == "No pestilence" else "--"
        ax.plot(result["ticks"], result["pop_delta"],
                color=SCENARIO_COLORS[sc_idx], label=sc["label"],
                linewidth=lw, linestyle=ls)

    ax.axvline(x=DAYS_IN_YEAR - 1, color="black", linestyle=":", linewidth=1, alpha=0.5)
    ax.axhline(y=0, color="black", linewidth=0.5, alpha=0.4)
    ax.set_title(f"Baseline health = {bh}", fontsize=10, fontweight="bold")
    ax.set_xlabel("Tick", fontsize=9)
    ax.set_ylabel("Population delta from start", fontsize=9)
    ax.tick_params(labelsize=8)
    if ax_idx == 0:
        ax.legend(fontsize=6.5, loc="lower right", ncol=2)

fig4.suptitle(
    "Population delta over 2 years — by baseline health\n"
    "(solid = no pestilence; dashed = pestilence scenarios; dotted = year 1 end)",
    fontsize=11, fontweight="bold"
)
fig4.tight_layout()
fig4.savefig("notebooks/population_growth/population_growth_by_health.png", dpi=120, bbox_inches="tight")
print("Saved: notebooks/population_growth/population_growth_by_health.png")

print("\nDone. All plots saved to dark_ages/simulations/notebooks/population_growth/")
