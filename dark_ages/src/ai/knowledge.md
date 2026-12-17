# AI Module

Stateless job-allocation AI for Dark Ages settlements. Lives in `src/ai/`.

Should be kept updated as changes are made.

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
| `rewardFunctions.js` | Named reward functions: `balanced`, `survivalist`, `expansionist`, `warlord`, plus `INDIVIDUAL_METRICS` |
| `jobAllocator.js` | Core AI: `allocateJobs(settlement, params)` — greedy per-worker scoring |
| `headlessRunner.js` | `HeadlessRunner` class + `evaluateParams(params, scenarios, rewardFn)` |
| `trainingScenarios.js` | `TRAINING_SCENARIOS` (24 scenarios), `SEED_TRAINING_SCENARIOS` (8 scenarios), `QUICK_TRAINING_SCENARIOS` (2 scenarios) |
| `geneticAlgorithm.js` | `runGA(options)` — GA with parallel worker support; returns plain object (sync) or Promise (async) |
| `gaWorker.js` | Worker thread script for parallel evaluation — uses `@babel/register` + jsdom |
| `ga_runner.test.js` | Jest-based GA runner script (not a real test — used to run the GA via `npm test`) |
| `index.js` | Re-export barrel |

---

## Architecture

### Job Allocator

The core algorithm in [`jobAllocator.js`](jobAllocator.js). Stateless pure function — takes a `Settlement` and a params object, resets all workers to 0, then greedily assigns one worker at a time to the highest-scoring building.

**Phase 1 — Resource scoring** (re-evaluated after every worker placed):

```
actualPerCapita = resourceStorage.supply.variable.currentValue / population
    (settlement-wide production rate — reuses the supply Variable that already
     aggregates all buildings' totalProduction via addSupply())

rationIdeal = popDemand.idealAmount.currentValue  (if resource has a pop demand)
            = 1                                    (otherwise)
idealPerCapita = params.idealProductionPerCapita[resource] × rationIdeal

resourceNeedScore = (idealPerCapita - actualPerCapita) / idealPerCapita
    → 1 when producing nothing, 0 when at ideal, negative when overproducing

resourceScore = resourceNeedScore × resourceImportance  (if need > 0)
              = resourceNeedScore / resourceImportance  (if overproducing)
```

**Score transfer**: if a building is blocked (missing inputs), its resource's score is transferred to the missing input resource using MAX semantics (not additive). E.g. coal's score transfers to wood when the charcoal kiln needs wood but none is being produced.

**Phase 2 — Building selection** (two modes):

*Standard mode* (default):
- Pick the highest-scoring resource
- Among buildings producing it, pick the one with highest `productivity × inputAvailabilityFactor`
- `inputAvailabilityFactor = 0.1` if any required input has neither production nor stock; `1.0` otherwise

*Cost-adjusted mode* (`params.useCostAdjustedAllocation = true`):
- Consider top N resources by score (N = `params.costAdjustedTopN`, default 3)
- For each, find the best building (highest `productivity × inputAvailabilityFactor`)
- Compute `efficiency = Δscore / (1 + inputManhourCost)` where:
  - `Δscore` = marginal improvement in resource score from adding one worker
  - `inputManhourCost = 0` if inputs are available; otherwise `Δproduction × localManhourCostPerUnit(building, settlement)`
- `localManhourCostPerUnit` recursively computes manhours per unit output using **actual building productivity** (`building.productivity.currentValue × productionRatio`), not idealised base values. For input resources, it finds the actual producing building in the settlement (highest productivity). Falls back to `defaultBuilding` with base `productionRatio` if none found.
- Pick the building with the highest efficiency

**Key design points:**
- `popDemand.idealAmount` is the *system-determined* ideal ration (e.g. coal auto-reduced in summer by `adjustCoalDemand()`), not the player-set ration
- `supply.variable.currentValue` is the production *rate* this tick, not the stockpile amount
- Multiple buildings can produce the same resource (Farm + HuntingCabin both produce food) — the settlement-wide sum handles this correctly
- Flow resources (`cumulates: false`) have no workers to assign — they don't appear in `resourceBuildings`
- The GA tunes `idealProductionPerCapita` and `resourceImportance` per resource (~38 floats total)
- `useCostAdjustedAllocation` and `costAdjustedTopN` are **not** part of the gene array — they are passed as `allocatorOptions` separately and merged into params after gene decode, keeping the gene space clean

### Parameters

Two numbers per resource in `AI_RESOURCE_NAMES` (19 resources):
- `idealProductionPerCapita`: multiplier on `popDemand.idealAmount` for rationed resources; raw rate for unrationed resources
- `resourceImportance`: how aggressively to staff buildings for this resource

`DEFAULT_AI_PARAMS` in [`aiParams.js`](aiParams.js) provides hand-tuned starting values. The GA explores from there.

### Headless Runner

[`HeadlessRunner`](headlessRunner.js) constructs a `Game` without starting the timer. The day-1 snap behaviour (health/happiness snap instantly, population frozen) is already built into `Game` construction — no special mode needed.

```js
const runner = new HeadlessRunner(scenarioConfig);
runner.allocateJobs(params);   // assign workers
// No tick needed — day-0 evaluation reads supply rates directly
const score = runner.evaluate('balanced');
runner.destroy();              // kill timer
```

`evaluateParams(params, scenarios, rewardFn)` runs this loop over all scenarios and returns `{ fitness, metrics, rawMetrics }` where:
- `metrics` = `{ support, health, happiness, economic, research, military }` — reward function scores (transformed)
- `rawMetrics` = `{ support, health, happiness, researchPerCapita, armyStrengthPerCap }` — raw settlement values (untransformed floats)

### Training Scenarios

[`trainingScenarios.js`](trainingScenarios.js) exports three sets:

| Export | Count | Description |
|--------|-------|-------------|
| `TRAINING_SCENARIOS` | 24 | 4 terrains × 3 research presets × 2 populations (40, 80) |
| `SEED_TRAINING_SCENARIOS` | 8 | 4 terrains × 2 research presets (none, advanced) × pop=80 — used for initial population eval and final tournament |
| `QUICK_TRAINING_SCENARIOS` | 2 | Farmlands + Marshlands, no research, pop=80 — for fast dev iteration |

All scenarios have:
- All buildings maxed (scaled to population); `HuntingCabin` uses `s(4)` — game's `maxSize: 3` caps it automatically
- No starting resources
- Events banned (`eventBanUntilDay: 999`)
- `skipTraitSelection: true`

**Research presets**:
- `RESEARCH_NONE`: no research
- `RESEARCH_BASIC`: housing, stone tools, agriculture, roads, brewing, health, tavern, military, **quarrying** — quarrying is included so the Quarry building is unlocked and the stone → stone tools chain (Quarry → Toolmaker) is viable
- `RESEARCH_ADVANCED`: everything in basic plus iron tools, iron weaponry, brick houses, mining (stonecutting), charcoal improvements, etc.

### Reward Functions

[`rewardFunctions.js`](rewardFunctions.js) — all functions take `(settlement, game)` and return a scalar.

**Individual metrics** (used by `INDIVIDUAL_METRICS` and `balancedReward`):
- `popularSupportReward`: `10 * support` when support is negative, `0.5 * support ** 0.25` otherwise. The second branch was mistyped as `* 0.25` until 2026-12-17, so parameters trained before then barely valued positive support: retrain before relying on them
- `healthReward`: `settlement.health.currentValue - 0.4` (baseline-subtracted)
- `happinessReward`: with `x = happiness - 0.15`: `x` when negative, `0.5 * x ** 0.25` otherwise
- `economicReward`: `0.1 × totalValue / pop` where `totalValue = Σ (supply × idealPrice)` using `settlement.idealPrices` (market-derived prices)
- `researchReward`: `0.35 * (researchSupply / pop) ** 0.4`
- `militaryReward`: `armyStrength / pop`

**`balancedReward`** weights: `0.50 support + 0.10 each for health, happiness, economic, research, military`

### Genetic Algorithm

[`runGA(options)`](geneticAlgorithm.js) — standard GA with tournament selection, uniform crossover, Gaussian mutation, elitism.

**Returns**: plain object (sync, `numWorkers=1`) or `Promise<object>` (async, `numWorkers>1`).

**Result shape**:
```js
{
    bestParams,          // params object for the tournament winner
    bestFitness,         // fitness of tournament winner on evalScenarios
    bestMetrics,         // { support, health, happiness, economic, research, military } — reward scores
    bestRawMetrics,      // { support, health, happiness, researchPerCapita, armyStrengthPerCap } — raw values
    initialBestFitness,  // best of initial population on same evalScenarios (for comparison)
    initialBestMetrics,
    history,             // [{ generation, fitness, metrics, rawMetrics }] — per-gen best on random scenarios
    finalPopulation,     // [{ params, fitness, metrics, rawMetrics }] — last generation
}
```

**Key options**:
| Option | Default | Description |
|--------|---------|-------------|
| `populationSize` | 50 | Number of individuals |
| `generations` | 200 | Number of generations |
| `eliteCount` | 2 | Top N individuals carried over unchanged |
| `tournamentSize` | 3 | k for tournament selection |
| `mutationRate` | 0.15 | Per-gene mutation probability |
| `mutationSigma` | 0.15 | Gaussian noise std dev as fraction of gene value |
| `crossoverRate` | 0.7 | Probability of crossover vs cloning |
| `rewardFunction` | `'balanced'` | Reward function name or custom `(settlement, game) => number` |
| `trainingScenarios` | `TRAINING_SCENARIOS` | Full scenario pool |
| `scenariosPerGeneration` | `null` | If set, randomly sample this many scenarios per generation |
| `seedScenarios` | `null` | Fixed scenarios for initial pop eval + final tournament (defaults to `trainingScenarios`) |
| `seedParams` | `null` | Array of params objects to seed the initial population |
| `numWorkers` | `null` (auto) | Number of parallel workers; `null` = `os.cpus().length`; `1` = synchronous |

**Evaluation flow**:
1. Build initial population (seeded from `seedParams` if provided; slot 0 = exact unperturbed)
2. Evaluate initial population on `evalScenarios = seedScenarios ?? trainingScenarios`
3. Track `initialBestFitness` for improvement reporting
4. For each generation: sample `scenariosPerGeneration` scenarios, build offspring, evaluate all in parallel
5. Track `generationBests[]` (genes of best individual per generation)
6. **Final tournament**: re-evaluate all `generationBests` on `evalScenarios` → pick winner as `bestFitness`
7. Return result

The final tournament ensures `bestFitness` and `initialBestFitness` are both measured on the same fixed scenario set, making the improvement delta meaningful.

### Parallel Evaluation

[`gaWorker.js`](gaWorker.js) is a Node.js worker thread script. It:
- Uses `@babel/register` to transform ES module imports at runtime (no Jest/Babel transform in workers)
- Sets up a `jsdom` environment (required by MUI/emotion loaded transitively by game code)
- Stubs `URL.createObjectURL`/`revokeObjectURL`
- Receives `{ tasks: [{ genes, scenarios, rewardFunction, allocatorOptions }] }` via `workerData`
- Returns `{ results: [{ fitness, metrics, rawMetrics }] }` via `parentPort.postMessage`
- `allocatorOptions` (e.g. `{ useCostAdjustedAllocation: true, costAdjustedTopN: 3 }`) is merged into params after gene decode in the worker

`evaluatePopulationParallel(individuals, scenarios, rewardFunction, numWorkers, allocatorOptions)` in `geneticAlgorithm.js`:
- Splits population into `numWorkers` chunks
- Spawns one Worker per chunk, passing `allocatorOptions` in each task
- Collects and flattens results in original order
- Falls back to synchronous evaluation when `numWorkers <= 1`

**Dependency**: `@babel/register` (devDependency, installed with `--legacy-peer-deps`).

---

## Running the GA

The GA is run via Jest as a script (not a real test):

```bash
# Standard overnight run (from repo root, not dark_ages/)
export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh" && \
GA_SEED_ALL=1 GA_WORKERS=15 GA_GENERATIONS=500 GA_POPULATION=35 \
GA_SCENARIOS_PER_GEN=5 GA_SEED_PERTURBATION=0.25 GA_SEED_SIGMA=0.08 GA_EVAL_EVERY=10 \
npm test -- --testPathPattern="ga_runner" --watchAll=false --no-coverage --verbose 2>&1 | tee tmp/ga_smoke.txt
```

Key flags explained:
- `GA_SEED_ALL=1` — seed from all previous result files (including checkpoints) for this reward fn
- `GA_WORKERS=15` — 15 parallel workers (leave 1 core free)
- `GA_SCENARIOS_PER_GEN=5` — sample 5 random scenarios per generation (faster, still diverse)
- `GA_SEED_PERTURBATION=0.25` — only 25% of loaded seeds are perturbed; 75% copied exactly
- `GA_SEED_SIGMA=0.08` — 8% Gaussian noise when perturbing (tighter than default 10%)
- `GA_EVAL_EVERY=10` — checkpoint every 10 generations; safe to interrupt at any time
- `tee tmp/ga_smoke.txt` — save terminal output to `tmp/` (gitignored)

**Environment variables**:
| Variable | Default | Description |
|----------|---------|-------------|
| `GA_REWARD` | `balanced` | Reward function name |
| `GA_GENERATIONS` | `50` | Number of generations |
| `GA_POPULATION` | `20` | Population size |
| `GA_SCENARIOS_PER_GEN` | all | Randomly sample N scenarios per generation |
| `GA_WORKERS` | cpu count | Number of parallel workers; `1` = synchronous |
| `GA_QUICK` | off | Use `QUICK_TRAINING_SCENARIOS` (2 scenarios) |
| `GA_SEED_FILE` | — | Load best params from a specific result file |
| `GA_SEED_LATEST` | off | Seed from most recent result file for this reward fn |
| `GA_SEED_ALL` | off | Seed from `bestParams` of ALL previous result files for this reward fn |
| `GA_SEED_PERTURBATION` | `1.0` | Probability [0,1] that each loaded seed (slots 1+) is perturbed |
| `GA_SEED_SIGMA` | `0.1` | Gaussian sigma as fraction of gene value when perturbing seeds |
| `GA_EVAL_EVERY` | `0` | Every N generations, run full tournament on seed scenarios and write a checkpoint file. `0` = disabled. |
| `GA_COST_ALLOC` | off | Enable cost-adjusted allocator (efficiency = Δscore / (1 + inputManhourCost)) |
| `GA_COST_ALLOC_TOP_N` | `3` | Number of top-scoring resources to consider in cost-adjusted mode |

**Seeding logic** (`ga_runner.test.js` + `buildInitialPopulation` in `geneticAlgorithm.js`):
- Slot 0 is always `DEFAULT_AI_PARAMS` (unperturbed baseline, never perturbed)
- Slots 1..N-1: loaded seeds, each independently perturbed with probability `GA_SEED_PERTURBATION` (coin toss); noise sigma = `GA_SEED_SIGMA × |v|`
- If `populationSize > seeds`: remaining slots are filled by uniform crossover of two randomly-chosen seeds + Gaussian mutation (sigma = `GA_SEED_SIGMA`), so the whole population explores the neighbourhood of the loaded seeds
- If no seeds: full population initialised from `DEFAULT_AI_PARAMS` with ±50% Gaussian noise
- When more seed entries exist than population slots: fitness-weighted sampling without replacement (min-max normalised to [0.1, 1.0])
- Checkpoint files are included in `GA_SEED_ALL`/`GA_SEED_LATEST` — they contain valid `bestParams`/`finalPopulation` and can be used to resume from an interrupted run

**Results** saved to `src/ai/ga_results/<reward>_final_<timestamp>.json`:
```json
{
    "meta": { "rewardFunction", "scenarios", "generations", "populationSize", "elapsedSeconds", "timestamp", "seededFrom" },
    "bestFitness": 0.309,
    "bestMetrics": { "support", "health", "happiness", "economic", "research", "military" },
    "bestRawMetrics": { "support", "health", "happiness", "researchPerCapita", "armyStrengthPerCap" },
    "bestParams": { "idealProductionPerCapita": {...}, "resourceImportance": {...} },
    "jobAllocations": [{ "scenarioId", "totalWorkers", "buildings": [{ "name", "workers", "totalJobs", "outputResource" }] }],
    "history": [{ "generation", "fitness", "metrics", "rawMetrics" }],
    "finalPopulation": [{ "params", "fitness", "metrics", "rawMetrics" }]
}
```

**Checkpoint files** (when `GA_EVAL_EVERY > 0`) saved to `src/ai/ga_results/<reward>_checkpoint_<timestamp>.json`:
- Same structure as final results (including `bestRawMetrics`, `jobAllocations`), plus `meta.checkpointGeneration`
- **Overwritten** every N generations — one file per run, always contains the latest checkpoint
- The timestamp is fixed at run start, so the checkpoint file has a stable name throughout the run
- Checkpoint files **are** included in `GA_SEED_ALL` / `GA_SEED_LATEST` — safe to use as seeds for the next run even if the previous run was interrupted

Results directory is gitignored. Benchmark/debug output goes in `tmp/` (also gitignored).

**Per-generation terminal output** (two rows per generation):
```
  Gen  | fit    | supp   | hlth   | happ   | econ   | res    | mil
       |        | sup    | hlt    | hap    |        | r/cap  | a/cap
  -----|--------|--------|--------|--------|--------|--------|------
    0  |  0.177 |  0.024 |  0.558 |  0.374 |  0.115 |  0.315 |  0.000  (52.7s)
       |        |  0.194 |  0.958 |  0.476 |        |  0.106 |  0.000
```
- Row 1: reward function scores (transformed, 3 d.p.)
- Row 2: raw settlement values — `sup`/`hlt`/`hap` are raw floats (0–1), `r/cap` = research supply/capita, `a/cap` = army strength/capita
- `econ` has no direct raw equivalent (it's a weighted sum of all production), so that column is blank in row 2

**Running the diagnostic** (`ai_diagnostic.test.js`):
```bash
# Default params
npm test -- --testPathPattern="ai_diagnostic" --watchAll=false --no-coverage --verbose

# Load params from a specific result file
DIAG_PARAMS_FILE=balanced_final_2024-01-01T12-00-00.json \
npm test -- --testPathPattern="ai_diagnostic" --watchAll=false --no-coverage --verbose

# Auto-load most recent result file for 'balanced' reward
DIAG_SEED_LATEST=1 DIAG_REWARD=balanced \
npm test -- --testPathPattern="ai_diagnostic" --watchAll=false --no-coverage --verbose
```

Diagnostic flags:
| Variable | Default | Description |
|----------|---------|-------------|
| `DIAG_PARAMS_FILE` | — | Filename in `ga_results/` to load `bestParams` from |
| `DIAG_SEED_LATEST` | off | Auto-load most recent result file for `DIAG_REWARD` |
| `DIAG_REWARD` | `balanced` | Reward function prefix to match when using `DIAG_SEED_LATEST` |

---

## Extensibility

The module is designed to be extended with:
- **Building construction AI**: `buildingAllocator.js` — score each possible build action
- **Research AI**: `researchAllocator.js` — score each available research item
- **Event response AI**: `eventResponder.js` — map event type → choice function
- **Live NPC AI**: attach a controller to `settlement.aiController` (hook to be added to `settlement.js`)

---

## Known Limitations / Future Work

- `runQuickGA` uses `require()` (CommonJS fallback) — should be refactored to a proper ES module import
- No unit tests for the AI module itself — add tests in `src/ai/ai.test.js` once the headless runner is validated
- Worker startup cost (jsdom + Babel transform) is paid once per generation batch — with very small populations the overhead dominates; consider reusing workers across generations (worker pool)
- `gaWorker.js` only supports named reward functions (string), not custom function objects — custom functions can't be serialised across the worker boundary
- The `console.error` suppression in `ga_runner.test.js` hides a pre-existing `source-map-support` stack overflow that fires when modifier subscription errors are logged in the main Jest process; this is harmless but should be fixed upstream in `variable.js`
