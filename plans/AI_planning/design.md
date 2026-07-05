# AI Planning — Dark Ages Settlement Manager

## Overview

This document covers the design for an AI that can manage a Dark Ages settlement. We're building it piece-by-piece, starting with **job allocation only**, but structuring the codebase so that building construction, research, and event responses can be added later without major refactoring.

---

## Phase 1 Goal: Stateless Job Allocator

A pure function that takes a `Settlement` and assigns workers to buildings optimally, according to a configurable reward function.

---

## 1. How the Game Is "Played" by an AI

### What already exists

The game already has all the hooks we need:

- [`settlement.adjustJobs()`](dark_ages/src/game_logic/settlement/settlement.js:429) — the existing auto-assign logic. It iterates buildings, scores them by priority, and assigns workers one at a time.
- [`settlement.addWorkersToBuilding(building, amount)`](dark_ages/src/game_logic/settlement/settlement.js:401) — the primitive for moving workers.
- [`building.setNewFilledJobs(n)`](dark_ages/src/game_logic/settlement/building.js) — sets workers directly.
- [`settlement.autoManageUnemployed`](dark_ages/src/game_logic/settlement/settlement.js:31) — flag that triggers `adjustJobs()` automatically on population/job changes.
- The scenario system (`scenarios.js`) already supports `startingBuildingSizes`, `preResearched`, terrain, etc. — so we can construct any desired starting state headlessly.

### What we need to add

The game currently runs in a browser with React and a `setInterval` timer. To run it headlessly (no browser, no UI), we need a **headless runner** — a JS module that:

1. Constructs a `Game` with a given scenario config
2. Advances ticks manually (like `forceTick()` does)
3. Reads reward metrics from the settlement's Variables
4. Does NOT require React or a DOM

The good news: the game logic is already cleanly separated from the UI. `game.js`, `settlement.js`, `building.js`, etc. have no React imports at the top level (React is only in the UI components at the bottom of those files). The `Timer` uses `setInterval` but also has `forceTick()`. We can construct a `Game`, never call `startTimer()`, and just call `gameClock.forceTick()` manually.

**Key insight**: Day 0 / day 1 behaviour already does exactly what we want for the AI training environment:
- `TrendingVariable`s (happiness, health) snap instantly via `forceResetTrend()` rather than trending
- Population is frozen (min/max modifiers on `populationSizeChange`)
- This is the "special mode" you described — it already exists and is triggered automatically on construction

So the AI training environment is essentially: construct a `Game` with the right scenario, call `forceTick()` once (to trigger day-1 snap), read the Variables, assign jobs, call `forceTick()` again, read reward.

---

## 2. Codebase Structure

```
dark_ages/src/
  ai/
    index.js              # Re-export barrel
    headlessRunner.js     # Constructs Game headlessly, advances ticks, reads metrics
    rewardFunctions.js    # Named reward functions (moods): popularSupport, military, economic, etc.
    jobAllocator.js       # The AI job allocator — takes settlement + params, assigns workers
    aiParams.js           # Default/named parameter sets (idealProductionPerCapita, resourceImportance)
    geneticAlgorithm.js   # GA runner: population of param sets, fitness eval, crossover/mutation
    trainingScenarios.js  # Defines the set of training scenarios (terrain × research combos)
```

All files in `src/ai/` are pure JS with no React imports. They import from `game_logic/` but never from UI components.

---

## 3. The Job Allocator Algorithm

Your proposed algorithm is sound. Here's my analysis and a slightly more precise formulation:

### The formula

For each building, the AI computes a score and assigns workers greedily to the highest-scoring building, one at a time, re-scoring after each assignment.

```
idealTarget(resource) = params.idealProductionPerCapita[resource] × popDemand.idealAmount.currentValue
                        (for resources with no pop demand, just params.idealProductionPerCapita[resource])

actualProductionPerCapita(resource) = totalSettlementProductionOfResource / population
    (sum of totalProduction across ALL buildings producing this resource, divided by pop)

importanceQuotient = (idealTarget - actualPerCapita) / idealTarget
    → 1 when producing nothing, 0 when at ideal, negative when overproducing

productivityPerWorker = building.productivity.currentValue × resource.productionRatio

if importanceQuotient > 0:
    score = importanceQuotient × resourceImportance × productivityPerWorker
if importanceQuotient ≤ 0:
    score = importanceQuotient / resourceImportance / productivityPerWorker
```

The GA tunes two numbers per resource: `idealProductionPerCapita` (a multiplier on the ration ideal) and `resourceImportance`.

### Key design decisions

**`idealTarget` incorporates the system ration ideal, not the player-set ration**

`popDemand.idealAmount` is a `Variable` that already reflects system-determined ideals — e.g. coal's `idealAmount` is automatically reduced in summer by `adjustCoalDemand()`. This is the right baseline: the AI should target what the game considers ideal for the current conditions, scaled by the GA-tuned `idealProductionPerCapita` multiplier.

For resources with no pop demand (wood, stone, iron, research, labourTime, military weapons), `idealProductionPerCapita` is a raw production rate per person per tick, tuned entirely by the GA.

**`actualProductionPerCapita` is settlement-wide production rate**

This is the sum of `totalProduction.currentValue` across all buildings producing the resource, divided by population. It is a production *rate* (units per tick), not a stockpile level. This is consistent with `idealTarget` being a rate.

Note: multiple buildings can produce the same resource — Farm and HuntingCabin both produce food. The settlement-wide sum correctly captures this: if farms are already producing plenty of food, the HuntingCabin also scores low for food even before any workers are assigned to it.

**Flow resources have no workers to assign**

Resources with `cumulates: false` (housing, roads, tools, religion, entertainment) are produced passively by non-`ResourceBuilding` buildings (Housing, Roads, Toolmaker, Church, Tavern). These buildings do not appear in `settlement.resourceBuildings` and cannot be assigned workers. The AI only operates on `resourceBuildings`. ✓

**Why the productivity asymmetry makes sense**

The same asymmetric pattern is applied to both `resourceImportance` and `productivityPerWorker`:

- **Positive score (underproducing)**: multiply by `productivityPerWorker`. A HuntingCabin (high productivity) scores *higher* than a Farm for the same resource need — "prefer efficient buildings when you need more output."
- **Negative score (overproducing)**: divide by `productivityPerWorker`. A HuntingCabin gets a *less negative* score than a Farm — "when already overproducing, prefer to keep workers in efficient buildings rather than inefficient ones."

The GA will compensate for magnitude imbalances via `resourceImportance`.

**Input resource penalty**

Buildings with missing inputs (`minPropDemandSatisfied < 1`) get an explicit `×0.1` score penalty, matching the existing `adjustJobs()` behaviour. Without this, the AI would assign workers to e.g. a Brewery with no food input, producing nothing.

### Pseudocode

```js
function allocateJobs(settlement, params) {
    // Reset all workers to 0
    for (const building of settlement.resourceBuildings) {
        building.setNewFilledJobs(0);
    }
    
    // Greedy assignment — re-run entire scoring after each worker placed
    let unemployed = settlement.unemployed.currentValue;
    while (unemployed > 0) {
        let bestBuilding = null;
        let bestScore = -Infinity;
        
        for (const building of settlement.resourceBuildings) {
            if (building.emptyJobs.currentValue <= 0) continue;
            const score = scoreBuildingForWorker(building, settlement, params);
            if (score > bestScore) {
                bestScore = score;
                bestBuilding = building;
            }
        }
        
        if (!bestBuilding) break;
        settlement.addWorkersToBuilding(bestBuilding, 1);
        unemployed--;
    }
}

function scoreBuildingForWorker(building, settlement, params) {
    const resource = building.outputResource;
    const pop = settlement.populationSizeExternal.currentValue;
    
    // Settlement-wide production rate for this resource.
    // resourceStorage.supply.variable is a VariableModifier whose inner Variable
    // accumulates all buildings' totalProduction via addSupply() — it already
    // sums across all buildings (e.g. Farm + HuntingCabin both contribute to food).
    const resourceStorage = settlement.resourceStorages.find(rs => rs.resource === resource);
    const actualPerCapita = resourceStorage.supply.variable.currentValue / pop;
    
    // Ideal target: GA param × system-determined ideal ration (if resource has a pop demand).
    // popDemand.idealAmount is a Variable already modified by season etc. (e.g. coal
    // demand is automatically reduced in summer by adjustCoalDemand()).
    const popDemand = Object.values(settlement.popDemands).find(d => d.resource === resource);
    const rationIdeal = popDemand ? popDemand.idealAmount.currentValue : 1;
    const idealPerCapita = params.idealProductionPerCapita[resource.name] * rationIdeal;
    
    const importance = params.resourceImportance[resource.name];
    const productivityPerWorker = building.productivity.currentValue * resource.productionRatio;
    
    const importanceQuotient = (idealPerCapita - actualPerCapita) / idealPerCapita;
    
    // Input resource penalty: if inputs are missing, heavily deprioritise
    const inputPenalty = building.minPropDemandSatisfied.currentValue < 1 ? 0.1 : 1;
    
    const score = importanceQuotient > 0
        ? importanceQuotient * importance * productivityPerWorker * inputPenalty
        : importanceQuotient / importance / productivityPerWorker * inputPenalty;
    
    return score;
}
```

---

## 4. Reward Functions ("Moods")

Each reward function takes a `Settlement` (after one tick) and returns a scalar score. Different moods weight different outcomes.

```js
// rewardFunctions.js

export const REWARD_FUNCTIONS = {
    popularSupport: (settlement) => {
        return settlement.support.currentValue;
    },
    
    military: (settlement) => {
        return settlement.armyStrength.currentValue / settlement.populationSizeExternal.currentValue;
    },
    
    economic: (settlement) => {
        // Total production value across all resource buildings
        return settlement.resourceBuildings.reduce((sum, b) => {
            return sum + b.totalProduction.currentValue * getResourceValue(b.outputResource);
        }, 0) / settlement.populationSizeExternal.currentValue;
    },
    
    wealth: (settlement, game) => {
        return game.treasury.currentValue;
    },
    
    health: (settlement) => {
        return settlement.health.currentValue;
    },
    
    research: (settlement) => {
        const rs = settlement.resourceStorages.find(rs => rs.resource === Resources.research);
        return rs.amount.currentValue;
    },
    
    // Composite "balanced" mood
    balanced: (settlement, game) => {
        return (
            0.4 * settlement.support.currentValue +
            0.2 * settlement.health.currentValue +
            0.2 * (settlement.resourceBuildings.reduce(...) / pop) +
            0.1 * game.treasury.currentValue / 100 +
            0.1 * researchPoints / 100
        );
    }
};
```

---

## 5. Training Environment

### The "Day 0" scenario

As you described: a settlement with all available buildings maxed out, no resources, in the day-1 snap mode. This is already how the game works on construction — we just need a scenario config that sets all building sizes to max.

**Key properties of this environment:**
- Health and happiness snap instantly (no trending lag) — so the reward is immediate
- Population is frozen — so we're not optimising for growth, just for the current tick's output
- No resources — so we're starting from a clean slate
- All buildings available — so the AI can assign workers to any building

**Training variations:**
- Different terrains (Farmlands, Woodlands, Marshlands, Mountains, NoTerrain)
- Different research unlocks (e.g. with/without Iron Tools, with/without Wooden Huts)
- Different population sizes (small/medium/large)

### What "one evaluation" looks like

1. Construct `Game` with training scenario (headlessly, no React)
2. Call `gameClock.forceTick()` once — triggers day-1 snap, all Variables settle
3. Call `allocateJobs(settlement, params)` — AI assigns all workers
4. Call `gameClock.forceTick()` once more — one tick of production runs
5. Read reward from settlement Variables
6. Return reward scalar

This is very fast (no real-time waiting) and deterministic (no random events, no trending).

---

## 6. Genetic Algorithm

### Parameter space

Two numbers per resource: `idealProductionPerCapita` and `resourceImportance`.

Resources that need tuning (those with buildings that employ workers):
- food, coal, wood, beer, medicinalHerbs, research, labourTime, stone, stoneBricks, iron, stoneTools/ironTools/steelTools, stoneWeaponry/ironWeaponry/steelWeaponry, bows, entertainment, religion

That's roughly 15–20 resources × 2 params = 30–40 floats per individual.

### GA design

```
Population: 50–100 individuals
Fitness: average reward across all training scenarios (terrain × research combos)
Selection: tournament selection (k=3)
Crossover: uniform crossover (each param independently from either parent)
Mutation: Gaussian noise on each param (σ = 0.1 × param value), with 10% mutation rate per param
Elitism: top 5 individuals survive unchanged
Generations: 100–500 (fast since each eval is a single tick)
```

### Where to run it

The GA can run in Node.js (same JS environment as the game) using the headless runner. No Python needed — though we could also port the settlement logic to Python if we want faster iteration. For now, JS is simpler since all the game logic is already there.

---

## 7. Extensibility Plan

The codebase is designed so that future AI capabilities slot in cleanly:

| Future capability | Where it goes | Notes |
|---|---|---|
| Building construction | `buildingAllocator.js` | Same pattern: score each possible build action, pick best |
| Research decisions | `researchAllocator.js` | Score each available research item by expected reward delta |
| Event responses | `eventResponder.js` | Map event type → choice function; can be rule-based initially |
| Multi-tick planning | `planner.js` | Rollout N ticks, pick action sequence with best terminal reward |
| NPC settlement AI | Reuse all of the above | Pass NPC settlement to same allocators |

The `headlessRunner.js` is the key enabler — once it exists, all of the above can be tested without a browser.

---

## 8. Hooking Into the Existing Game

### For the AI to play the game live (not just in training)

The simplest approach: add an `aiController` property to `Settlement`. Each tick, if `aiController` is set, call `aiController.tick(settlement)` instead of (or after) the normal player controls.

```js
// In settlement.js, in the timer subscription:
this.gameClock.subscribe(() => {
    if (this.aiController) {
        this.aiController.tick(this);
    }
}, priority: 500); // After supply/demand, before end-of-tick
```

The `aiController` object would be an instance of `JobAllocatorAI` (or a composite AI that does jobs + buildings + research). This is a minimal change to `settlement.js` — one optional property and one conditional call.

### For the NPC settlement

The NPC settlement (`game.settlements[1]`) currently has no AI. We can attach a `JobAllocatorAI` to it with a "balanced" mood and let it run automatically.

---

## 9. Open Questions / Things to Discuss

1. **`idealProductionPerCapita` for stockpile resources**: For food/coal (consumed per tick), this maps naturally to the ration demand. For wood/stone/iron (stockpiled), should it be a desired production rate per tick, or a desired stockpile level? The latter is harder to define without knowing how long we're planning ahead.

2. **Flow resources in the score**: Housing, roads, tools, religion, entertainment are flow resources — their "amount" is the current excess, not a stockpile. Should the AI score these buildings differently? Or should `idealProductionPerCapita` for these be "desired excess per capita"?

3. **Buildings with no output resource**: `Storage`, `Housing`, `Roads` are not `ResourceBuilding`s — they don't appear in `resourceBuildings` and can't be assigned workers. The AI only needs to handle `resourceBuildings`. ✓

4. **Input resource constraints**: Some buildings (Brewery, CharcoalKiln, Tavern, Stonecutters, Toolmaker, WeaponMaker) require input resources. The existing `minPropDemandSatisfied` Variable already handles this — if inputs are missing, production is zero. The AI should probably deprioritise these buildings when inputs are unavailable (same as the existing `adjustJobs()` does with the `×0.1` multiplier).

5. **Should the GA run in JS or Python?**: JS is simpler (no porting needed), but Python has better ML tooling (numpy, scipy, etc.). For a simple GA, JS is fine. If we later want more sophisticated optimisation (e.g. CMA-ES), Python would be better.

6. **Multi-settlement training**: The game has two settlements. Should the AI be trained on both simultaneously, or one at a time? For simplicity, start with one.

---

## 10. Implementation Order

1. **`headlessRunner.js`** — construct Game headlessly, advance ticks, read metrics. This is the foundation everything else depends on.
2. **`rewardFunctions.js`** — define the reward functions. Simple, no dependencies.
3. **`aiParams.js`** — define the parameter schema and some hand-tuned starting values.
4. **`jobAllocator.js`** — implement the scoring algorithm. Test it manually first.
5. **`trainingScenarios.js`** — define the training scenario matrix.
6. **`geneticAlgorithm.js`** — implement the GA runner.
7. Wire the AI into the live game (optional, for playtesting).

---

## 11. Files to Create

| File | Purpose |
|------|---------|
| `dark_ages/src/ai/headlessRunner.js` | Headless game runner |
| `dark_ages/src/ai/rewardFunctions.js` | Reward function definitions |
| `dark_ages/src/ai/aiParams.js` | Parameter schema + defaults |
| `dark_ages/src/ai/jobAllocator.js` | Job allocation algorithm |
| `dark_ages/src/ai/trainingScenarios.js` | Training scenario matrix |
| `dark_ages/src/ai/geneticAlgorithm.js` | GA runner |
| `dark_ages/src/ai/index.js` | Re-export barrel |
| `plans/AI_planning/design.md` | This document |

No changes to existing game files are needed for Phase 1 (training + evaluation). The only existing-file change needed is the optional `aiController` hook in `settlement.js` for live play.

---

## 12. Notes on the Existing `adjustJobs()`

The existing [`settlement.adjustJobs()`](dark_ages/src/game_logic/settlement/settlement.js:429) is a heuristic that works well for the player's auto-assign. The AI's `allocateJobs()` is a **replacement** for this heuristic, not a wrapper around it. The AI will call `building.setNewFilledJobs(0)` to reset all workers, then assign from scratch using its own scoring.

The existing `calculateBuildingJobPriority()` method uses:
- Array position preference (`-i/20`)
- Fill ratio preference (`filledJobs/totalJobs`)
- Storage level penalty (`-0.2 * amount / storageSizeMultiplier`)
- Pop demand bonus (`+0.3`)
- Input resource penalty (`×0.1`)

The AI's scoring is more principled (explicit `idealProductionPerCapita` and `resourceImportance` parameters) and is what we'll optimise via the GA. The existing heuristic can remain as the player's auto-assign option.
