# AI Module

Stateless job-allocation AI for Dark Ages settlements. Lives in `src/ai/`.

Should be kept updated as changes are made

## Instructions for AI Assistants

> **Read this before making any changes.**
>
> - **Always update all relevant knowledge.md files** when you make changes, add features, or fix bugs.
> - **Do not make game design decisions without asking.** If unsure whether something is a feature or a bug, ask.
> - **Bugs may be fixed without confirmation**, but if you are unsure whether something is intentional, ask first.
> - **Do not assume the developer will catch mistakes in your edits.** Be conservative and explicit.

See also: [`plans/AI_planning/design.md`](../../../../plans/AI_planning/design.md) for the full design rationale.

---

## File Index

| File | Purpose |
|------|---------|
| `aiParams.js` | Parameter schema, defaults, serialisation helpers (`paramsToArray`, `arrayToParams`, `clampParams`) |
| `rewardFunctions.js` | Named reward functions ("moods"): `balanced`, `survivalist`, `expansionist`, `warlord`, plus individual metrics |
| `jobAllocator.js` | Core AI: `allocateJobs(settlement, params)` and `scoreBuildingForWorker(building, settlement, params)` |
| `headlessRunner.js` | `HeadlessRunner` class — constructs `Game` headlessly, advances ticks manually, evaluates reward. Also exports `evaluateParams(params, scenarios, rewardFn)` |
| `trainingScenarios.js` | `TRAINING_SCENARIOS` (36 scenarios: 4 terrains × 3 research levels × 3 populations) and `QUICK_TRAINING_SCENARIOS` (2 scenarios for fast dev iteration) |
| `geneticAlgorithm.js` | `runGA(options)` — genetic algorithm for tuning AI params |
| `index.js` | Re-export barrel |

---

## Architecture

### Job Allocator

The core algorithm in [`jobAllocator.js`](jobAllocator.js). Stateless pure function — takes a `Settlement` and a params object, resets all workers to 0, then greedily assigns one worker at a time to the highest-scoring building.

**Scoring formula** (per building, re-evaluated after every worker placed):

```
actualPerCapita = resourceStorage.supply.variable.currentValue / population
    (settlement-wide production rate — reuses the supply Variable that already
     aggregates all buildings' totalProduction via addSupply())

rationIdeal = popDemand.idealAmount.currentValue  (if resource has a pop demand)
            = 1                                    (otherwise)
idealPerCapita = params.idealProductionPerCapita[resource] × rationIdeal

importanceQuotient = (idealPerCapita - actualPerCapita) / idealPerCapita
    → 1 when producing nothing, 0 when at ideal, negative when overproducing

productivityPerWorker = building.productivity.currentValue × resource.productionRatio
inputPenalty = 0.1 if building.minPropDemandSatisfied < 1, else 1

if importanceQuotient > 0:
    score = importanceQuotient × resourceImportance × productivityPerWorker × inputPenalty
else:
    score = importanceQuotient / resourceImportance / productivityPerWorker × inputPenalty
```

**Key design points:**
- `popDemand.idealAmount` is the *system-determined* ideal ration (e.g. coal auto-reduced in summer by `adjustCoalDemand()`), not the player-set ration
- `supply.variable.currentValue` is the production *rate* this tick, not the stockpile amount
- Multiple buildings can produce the same resource (Farm + HuntingCabin both produce food) — the settlement-wide sum handles this correctly
- Flow resources (`cumulates: false`) have no workers to assign — they don't appear in `resourceBuildings`
- The GA tunes `idealProductionPerCapita` and `resourceImportance` per resource (~34 floats total)

### Parameters

Two numbers per resource in `AI_RESOURCE_NAMES` (17 resources):
- `idealProductionPerCapita`: multiplier on `popDemand.idealAmount` for rationed resources; raw rate for unrationed resources
- `resourceImportance`: how aggressively to staff buildings for this resource

`DEFAULT_AI_PARAMS` in [`aiParams.js`](aiParams.js) provides hand-tuned starting values. The GA explores from there.

### Headless Runner

[`HeadlessRunner`](headlessRunner.js) constructs a `Game` without starting the timer. The day-1 snap behaviour (health/happiness snap instantly, population frozen) is already built into `Game` construction — no special mode needed.

```js
const runner = new HeadlessRunner(scenarioConfig);
runner.allocateJobs(params);   // assign workers
runner.advanceTick();          // one tick of production
const score = runner.evaluate('balanced');
runner.destroy();              // kill timer
```

### Training Scenarios

[`TRAINING_SCENARIOS`](trainingScenarios.js): 36 scenarios (4 terrains × 3 research presets × 3 populations).
All scenarios have:
- All buildings maxed (scaled to population)
- No starting resources
- Events banned (`eventBanUntilDay: 999`)
- `skipTraitSelection: true`

### Genetic Algorithm

[`runGA(options)`](geneticAlgorithm.js): standard GA with tournament selection, uniform crossover, Gaussian mutation, elitism.

```js
import { runGA } from './ai/geneticAlgorithm.js';
import { TRAINING_SCENARIOS } from './ai/trainingScenarios.js';

const result = runGA({
    trainingScenarios: TRAINING_SCENARIOS,
    rewardFunction: 'balanced',
    generations: 200,
    populationSize: 50,
    onGeneration: (gen, best) => console.log(`Gen ${gen}: ${best.fitness.toFixed(4)}`),
});
console.log(result.bestParams);
```

---

## Extensibility

The module is designed to be extended with:
- **Building construction AI**: `buildingAllocator.js` — score each possible build action
- **Research AI**: `researchAllocator.js` — score each available research item
- **Event response AI**: `eventResponder.js` — map event type → choice function
- **Live NPC AI**: attach a controller to `settlement.aiController` (hook to be added to `settlement.js`)

---

## Known Limitations / Future Work

- The GA runner uses `require()` in `runQuickGA` (CommonJS fallback) — should be refactored to a proper ES module import if used in a browser context
- No tests yet for the AI module itself — add tests in `src/ai/ai.test.js` once the headless runner is validated
- The `runGA` function is synchronous and blocking — for large populations/generations, consider making it async with `setTimeout` yields
- `TRAINING_SCENARIOS` uses `new NobleUpbringing().name` etc. at module load time — these construct trait instances just for their `.name` property; harmless but slightly wasteful
