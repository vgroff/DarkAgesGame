# Dark Ages Game

Medieval strategy/management game built with React.

## Instructions for AI Assistants

> **Read this before making any changes.**
> When condensing context, always ensure the following rules are copied out word for word. 
>
> You must always re-read the entire top-level knowledge.md file after you have condensed context.
>
> These knowledge files are maintained by a developer who may not read every line of AI-generated edits. The following rules apply:
>
> - **Always update all relevant knowledge.md files** when you make changes, add features, or fix bugs.
> - **Do not make game design decisions without asking.** If you are unsure whether something is a feature or a bug, ask. Lean towards asking rather than assuming. Ask in the chat, or by giving me a .md design document to read, but never by making edits for me to check. In some cases you may even be given auto-approved edit perms for the duration of a task, in which case I will not read any code edits either way. If you make an edit and only realise it's implications after making it, it's better to check with me regarding what you did than to ignore it.
> - **Always use Variables and Modifiers, and always base them on existing Variables and Modifiers, wherever possible.** There should be a very good reason for not doing so. Every number should be traceable to the numbers it comes from, all the way down. See "Variable Display Philosophy" below.
> - **Bugs may be fixed without confirmation**, but if you are unsure whether something is intentional design or a bug, ask first.
> - **The developer's notes (handwritten_notes.md) are rough and may contain incorrect analysis or bad solutions.** The problems they point to are likely real, but the proposed solutions should be questioned. Use them as direction, not prescription.
> - **Do not assume the developer will catch mistakes in your edits.** Be conservative and explicit about what you are changing and why.

There are knowledge.md files like this one at most levels of the repo, read those if you are missing context for a task. Always update all relevant knowledge.md files as you make changes/add features/fix bugs etc...

## Project Overview

- Single-player medieval strategy/management game
- Player manages settlements, characters, resources, and events
- React-based UI with Material-UI (MUI v5) components and Bootstrap CSS
- Core state management via a custom reactive Variable/Modifier pattern (no Redux/Zustand)
- Game clock drives all time-based mechanics via `setInterval`
- Save/load via JSON serialization with circular-reference tracking (`$ref`/`$id`) — **known not to work, and not needed yet** (see "Save/Load System" below)

## Running Tests

### Python simulations (uv)

#### Notebooks convention

Each simulation lives in its own subfolder under `simulations/notebooks/`. The subfolder must contain:
- `simulation.py` — the main script (run from `dark_ages/simulations/` so relative output paths resolve)
- `changes.md` — a log of all deliberate math modifications vs the JS baseline, with a "Current state" table

This makes it easy to track what has been changed from the game's actual math and why. The JS source is always the ground truth; notebooks are for exploration only.

```sh
cd dark_ages/simulations && uv run pytest tests/ -v
```

79 tests, all passing. Mirrors the JS `variable/variable.test.js` suite exactly.

### JavaScript (Jest via react-scripts)

Tests use Jest via `react-scripts`. On Windows, from `dark_ages/` in Git Bash:

```sh
export PATH="/c/Program Files/nodejs:$PATH"
CI=true npx --no-install react-scripts test --watchAll=false --maxWorkers=2 --testPathIgnorePatterns ga_runner --testPathIgnorePatterns ai_diagnostic
```

- **Always pass `--maxWorkers=2`.** By default Jest starts about one process per core, and several agents testing at once can use up all the memory.
- `ga_runner` and `ai_diagnostic` are slow training/diagnostic scripts, not tests.
- In a git worktree under `.claude/`, Jest may find no tests. Add `--testMatch '**/*.test.js'`.

On Linux, `npm`/`node` are managed by nvm and not on the default `PATH` in non-interactive shells, so use the nvm dot-source form (works in both `sh` and `zsh`):

```sh
export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh" && cd dark_ages && npm test -- --watchAll=false
```

Alternatively, prefix with the nvm node bin path directly:

```sh
PATH="/home/vincent/.nvm/versions/node/v20.10.0/bin:$PATH" npm test -- --watchAll=false --no-coverage
```

Run from the `dark_ages/` directory. Test files live in `src/game_logic/`:
- `scenario_debug.test.js` — smoke test: constructs all scenarios, checks no ERROR logs
- `character_culture.test.js` — culture/religion trait activation, name lists, compatibility
- `game_logic.test.js` — broader game logic: variables, rebellion, save/load round-trip
- `variable/variable.test.js` — comprehensive unit tests for the entire variable system: `Variable`, `VariableModifier`, `UnaryModifier`, `Cumulator`, `TrendingVariable`, `AggregatorModifier`, `ListAggModifier`, `SumAggModifier`
- `events/events.test.js` — every event and choice on a real game: the effects, what the player reads, and when they happen
- `events/battle.test.js` — whole battles with a fixed random seed, including the log
- `events/eventsUI.test.js` — clicks through the pop-ups of events and battles
- `diplomacy.test.js` — trade agreements, and which ones the NPC accepts
- `game.test.js` — messages, game over, the first day, every field of a scenario, and whether the scenarios and difficulties are consistent
- `character_traits.test.js` — every trait, culture, religion and privilege does what its text says and can be undone exactly; the clock waits for choices
- `timer.test.js` (with the calendar), `rolling.test.js` (exact probabilities), `logger.test.js`, `utils.test.js` (with tooltips and themes), `UIBase.test.js` — the small helpers
- `variable/variable_display.test.js` — what the player sees of a Variable and in its tooltip
- `ScenarioSelectUI.test.js`, `TutorialUI.test.js`, `../App.test.js` — light tests that click through the first screen, the tutorial and the app
- `settlement/market.test.js`, `settlement/research.test.js`, `settlement/rationing.test.js`, `settlement/terrain.test.js` — the rules of each, and that everything does what its text says
- `faction.test.js` — faction treasuries, bankruptcy and privileges
- `settlement/building.test.js` — upgrades, downgrades and the buttons of buildings
- `settlement/bonus.test.js` — applies every bonus class to two targets at once, and undoes it on each of them separately
- `characterisation.test.js` — runs whole games with a fixed random seed; checks for NaN, determinism, leaked subscriptions and Variables that were not updated. Can also dump the trajectories to a file, to see exactly which numbers a change moves (see the comment at its top)
- `playerActions.test.js` — every player action: allowed, refused with a reason, and that the buttons follow the same rules
- `settlement/settlementUI.test.js` — every settlement tab renders, and its main buttons work
- `settlement/job_priority_experiment.test.js` — not a test but an experiment, skipped by default; see `settlement/knowledge.md`
- `settlement/settlement.test.js` — unit tests for the settlement subsystem: `ResourceStorage` supply/demand, `Building` build/demolish, `ResourceBuilding` production, `Settlement` jobs/rebellion/army/bonuses/population
- `settlement/allocation.test.js` — who gets how much of a scarce resource: the calculation with fixed and random cases, and its tooltips
- `settlement/resource.test.js` — `ResourceStorage` by itself: sharing by priority, limits, overflow, one-off changes
- `settlement/production.test.js` — real buildings on shared storages: chains, scarce inputs, upgrades
- `settlement/resource_flow.test.js` — real games over many days: all goods are accounted for, and the order of clicks doesn't matter
- `settlement/resource_quirks.test.js` — odd behaviour of the resource system as it is today, with exact numbers, and known bugs (see the catalogue in `settlement/knowledge.md`)

In `src/playtest/` (see `src/playtest/knowledge.md`):
- `checks.test.js` — breaks a game on purpose, once for every automatic check, to show that the check notices it
- `inspect.test.js` — finding Variables by path, showing them as text the way their tooltips do, and repeating games from a seed
- `randomPlay.test.js` — a few short games with random moves and all checks. `node src/playtest/run.js` plays many, and reports the problems with the shortest moves that lead to them

To run only specific test files:

```sh
export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh" && cd dark_ages && npm test -- --testPathPattern="character_culture|game_logic|scenario_debug" --watchAll=false
export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh" && cd dark_ages && npm test -- --testPathPattern="variable/variable" --watchAll=false
export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh" && cd dark_ages && npm test -- --testPathPattern="settlement/settlement" --watchAll=false
```

## Repository Structure

```
dark_ages/
  simulations/                    # Python simulation/analysis environment (uv project)
    dark_ages_sim/                # Python port of the variable/ subsystem
    tests/                        # 79 unit tests mirroring variable/variable.test.js
    notebooks/                    # Plotting scripts — each simulation in its own subfolder
      population_growth/          # Population growth × pestilence simulation
    knowledge.md                  # AI assistant notes for the simulations folder
    plan.md                       # Design document for the simulations folder
  src/
    App.js                        # Root React component; owns game instance, save/load UI, scenario select
    index.js                      # ReactDOM entry point
    ai/                           # AI module — headless runner, job allocator, GA trainer
      aiParams.js                 # Parameter schema + defaults (idealProductionPerCapita, resourceImportance)
      rewardFunctions.js          # Named reward functions ("moods"): balanced, survivalist, etc.
      jobAllocator.js             # Core AI: allocateJobs() + scoreBuildingForWorker()
      headlessRunner.js           # HeadlessRunner class + evaluateParams() — no React/DOM required
      trainingScenarios.js        # 36 training scenarios (4 terrains × 3 research × 3 populations)
      geneticAlgorithm.js         # runGA() — tunes AI params via genetic algorithm
      index.js                    # Re-export barrel
      knowledge.md                # AI assistant notes for the AI module
    playtest/                     # Checks that look for problems while the game is played, a random player, and Variables as text (see its knowledge.md)
    game_logic/
      config.js                   # Global UI config (buttonVariant)
      game.js                     # Game class: top-level orchestrator; accepts scenario config
      scenarios.js                # Scenario definitions (plain data objects, no game imports)
      ScenarioSelectUI.js         # Scenario selection screen shown before game starts
      diplomacy.js                # TradeAgreement class + npcWillAcceptTrade() (§5)
      diplomacyUI.js              # Trade agreements and proposals, in the settlement of an NPC
      playerActions.js            # Everything the player can do, and when it is allowed
      timer.js                    # Timer extends Variable; drives all ticks
      seasons.js                  # Season constants + daysInYear (= 12!)
      rolling.js                  # Dice-roll helpers (success/failure/major)
      character.js                # Character, Culture, Trait, Faction
      characterUI.js              # Character, faction and research screens
      events/                     # Event class, all concrete events, battles, and their pop-ups
      DraggableModal.js           # Pop-up that can be dragged and resized
      logger.js                   # Singleton Logger + LoggerComponent (debug inspector)
      save_load.js                # serializeObject / deserializeObject (JSON save system)
      UIBase.js                   # Base React class component with Variable subscriptions
      UIUtils.js                  # Re-export barrel for variable system
      utils.js                    # titleCase, roundNumber, HTMLTooltip, CustomTooltip
      gameUI.js                   # Top-level game layout component
      hud.js                      # HUD: timer display, play/pause/next-day, treasury
      mainUI.js                   # Main panel: renders Settlement or Character view
      sidePanelUI.js              # Side panel: settlement/character navigation list
      TutorialUI.js               # In-game tutorial / how-to-play page
      variable/                   # Core reactive state system
      settlement/                 # Settlement, buildings, resources, market, research
```

## Architecture Overview

### Reactive State: Variable → Modifier → Subscriber

All numeric game state lives in `Variable` instances. A `Variable`:
- Has a `baseValue` and a list of `AbstractModifier` objects
- Recalculates `currentValue` by applying modifiers in priority order
- Notifies `subscriptions` (sorted by priority) when `currentValue` changes
- Supports `min`/`max` bounds (themselves Variables)
- Carries `explanations` for tooltip display

Modifiers are `VariableModifier` (wraps another Variable) or `UnaryModifier` (e.g. `castInt`). Modifier types include: `addition`, `subtraction`, `multiplication`, `division`, `exponentiation`, `invLogit`, `scaledAddition`, `scaledMultiplication`, `min`, `max`, `minBase`, `roundTo`, `castInt`.

Specialised Variable subclasses:
- **`Cumulator`** – accumulates over time; on each timer tick, sets `baseValue = currentValue` (i.e. "banks" the change). Used for treasury, resources, population.
- **`TrendingVariable`** – smoothly interpolates `currentValue` toward a target at configurable up/down speeds. Used for happiness and health to prevent instant swings.

### Timer

`Timer` extends `Variable`. It increments its value by 1 on each `setInterval` tick (`every` ms). All time-based systems subscribe to the game clock. The game clock uses `daysInYear = 12` (not 365), so a "year" is 12 ticks.

There are two timers:
- **Game clock** (`every: 800ms`) – drives all game mechanics
- **Internal timer** (`every: 500ms`) – drives React UI re-renders (passed as `internalTimer` prop)

### Game Class

`Game` is the top-level orchestrator:
- Constructor now accepts an optional `scenario` plain config object (from `scenarios.js`)
- Creates `gameClock`, `playerCharacter`, two `Settlement` instances
- `game.treasury` and `game.bankrupt` (0 or 1) are those of the player's faction: each `Faction` has its own (see `src/game_logic/knowledge.md`)
- Holds `globalEvents` (currently only `HarvestEvent`)
- `triggerChecks()` is called each tick to fire eligible events
- `handleRebellion()` handles settlement loss; game-over if all settlements lost
- `_applyScenario(scenario)` applies scenario overrides after full construction
- Day 1 behaviour: trending variables (happiness/health) snap instantly to their long-term values on day 1 and continue to snap whenever the player changes anything (rationing, workers, etc.) before pressing Play. Direct subscriptions to `happiness` and `health` call `forceResetTrend()` on any change. At construction time, `recalculate()` is called explicitly on both before `forceResetTrend()` to ensure all modifier chains have propagated, so displayed values are correct from game load. Subscriptions are removed on day 2. Population is frozen via `min`/`max` modifiers on `populationSizeChange` (both removed on day 2).

### Scenario System

Scenarios are plain data objects defined in `scenarios.js`. They are passed to `new Game(scenario)` and interpreted by `_applyScenario()`. No game classes are imported in `scenarios.js`.

**Available scenarios** (`SCENARIOS` object, also exported as `SCENARIO_LIST` array):
- `newGame` — standard start, 37 pop, 10 gold; the player picks terrain and a difficulty preset or sliders (`DIFFICULTY_PRESETS.intended` / `.easy`)
- `testScenario` — 80 pop, 500 gold, pre-built mid-game settlement, pre-set traits, army (10 iron spears, 8 short bows), normal events
- `banditRaid` — same as `testScenario` but with `BanditRaid` forced on day 1

**Scenario config fields:**
| Field | Type | Description |
|-------|------|-------------|
| `startingPopulation` | number | Player settlement starting population (default 37) |
| `startingTreasury` | number | Starting gold (default 10) |
| `startingResources` | `{[resourceName]: number}` | Amount of each resource of the player settlement (replaces the default) |
| `startingBuildingSizes` | `{[buildingName]: number}` | Force building sizes (uses building `.name` static strings) |
| `startingBuildingUpgrades` | `{[buildingName]: number}` | Force upgrades by index (0 = first upgrade) |
| `startingArmy` | `{[unitResourceName]: number}` | Pre-arm soldiers (weapon resources must be in `startingResources`) |
| `preResearched` | `string[]` | Research item names to pre-activate (bypasses cost) |
| `skipTraitSelection` | boolean | Auto-fill player traits so game doesn't force-stop on day 1 |
| `playerTraits` | `{childhoodTrait?, abilityTrait?, personalityTrait?, fameTrait?, trinketTrait?}` | Specific trait names per group |
| `forceEventsOnDayOne` | `string[]` | Event class names to fire on day 1 (e.g. `'BanditRaid'`) |
| `banditRaidBanDays` | number \| null | Override bandit raid ban period; `null` = use default (2 years) |
| `researchRateMultiplier` | number \| null | Multiplication modifier on Library productivity (e.g. `1.15`) |
| `generalProductivityBonus` | number \| null | Multiplication modifier on settlement `generalProductivity` |
| `legitimacyBonus` | number \| null | Addition modifier on player character `legitimacy` |
| `eventBanUntilDay` | number \| null | Ban all settlement events until this day (grace period) |
| `goodFirstYearHarvest` | boolean | If true (default), forces the first harvest to be a "success" outcome (modifier=1.0, "Good" quality). Prevents a terrible first harvest ruining the start. |
| `startingLabourTime` | number \| null | Override the starting labour time resource amount. 500 = intended, 1000 = easy. Controlled by the difficulty slider in ScenarioSelectUI. |
| `battleCasualtyDeathRate` | number | Fraction of battle casualties that are permanent deaths (rest recover as injured). Default 0.4 (40% die). Easy = 0.2. Controlled by difficulty slider. |

**`_applyScenario(scenario)` steps (in order):** building sizes → building upgrades → starting resources (sets the amount, not additive) → pre-research → pre-arm soldiers → player traits → player religion → bandit raid ban → forced day-1 events → research rate multiplier → general productivity bonus → legitimacy bonus → event ban → starting labour time → auto-assign workers. Sizes and upgrades come before resources because upgrades can destroy the old output resource. See `src/game_logic/knowledge.md` for detail.

**`ScenarioSelectUI`** (React class component):
- Props: `onStart: (scenarioConfig) => void`
- Two top-level modes: **New Game** and **Custom Scenario** (selected via card buttons)
- **New Game**: terrain selector (always visible) + always-visible Intended/Easy preset buttons + collapsible advanced sliders
- **Custom Scenario**: full playtest builder — load `testScenario` or `banditRaid` as a preset, then adjust via collapsible sections: Population & Treasury, Settlement Terrain, Buildings (sizes + upgrades), Research (per-item checkboxes), Army (unit counts), Starting Resources, Force Events on Day 1, Difficulty Modifiers
- `buildFinalConfig()` builds the final config: New Game spreads `SCENARIOS.newGame` + difficulty overrides; Custom Scenario spreads `SCENARIOS.testScenario` (structural base) + all custom fields including `startingBuildingSizes`, `startingBuildingUpgrades`, `preResearched`, `startingArmy`
- No loose string literals — uses `Building.name` statics, `Resources.x.name`, `Research.tree.category[i].name`, `MilitaryUnits.meleeUnitNames`/`bowUnitNames`
- Helper components: `CollapsibleHeader`, `DifficultySlider`, `TerrainSelector`, `UpgradeButton`

**`App.js` flow:**
- `scenarioChosen` state (boolean) controls whether `ScenarioSelectUI` or `GameUI` is shown
- `handleScenarioStart(scenarioConfig)` creates `new Game(scenarioConfig)` and sets `scenarioChosen = true`
- Game clock is NOT started in `handleScenarioStart` — player uses HUD Play button
- "↩ Scenario Select" button stops game clock and returns to scenario select
- Loading a save file also sets `scenarioChosen = true` (skips scenario select)
- Load save file input is shown on both the scenario select screen and the game screen
- Custom Scenario mode passes a config with `id: 'customScenario'` — `Game` treats it identically to any other scenario config

### UI Architecture

- `App.js` owns the `Game` instance and save/load logic
- `GameUI` renders a 3-column layout: SidePanel | MainUI+HUD | Logger
- `UIBase` is the base class for all class-based UI components; it subscribes to a list of Variables and calls `setState` on change
- `MainUI` renders either `SettlementComponent` or `CharacterComponent` depending on what is selected
- Everything the player does goes through `playerActions.js`, which also decides whether a button is enabled. See `src/game_logic/knowledge.md`
- The UI files (`*UI.js`) import the logic, never the other way round
- `SidePanel` lists player character and all settlements as clickable nav items; also has 📜 Research and 📖 How to Play (tutorial) nav items
- `HUD` shows timer, harvest quality, play/pause/next-day buttons, treasury
- `TutorialUI` is a pure React component (no Variable subscriptions) shown when the player clicks 📖 How to Play in the side panel; contains interactive tooltip and trending-variable demos

## Key Concepts

### Game Systems

#### Characters
- Have a `Culture` (Celtic, Roman, Byzantine, Germanic, or Viking), each providing cultural `Trait`s
- Have a `Religion` (CelticPagan, GermanPagan, Christianity, RomanPagan, CelticChristianity, or NorsePagan), each providing religious `Trait`s
- Available religions per culture are defined in `CULTURE_RELIGION_COMPATIBILITY`; changing culture resets religion to the new culture's default if the old religion is no longer compatible
- Have 5 trait groups: childhood, ability, personality, fame, trinket
- Skills: `strategy`, `diplomacy`, `administration` (all `Variable`)
- `administrativeEfficiency` = 0.9 + 0.3 × administration (affects settlement productivity)
- `legitimacy` Variable affects settlement `localLegitimacy` and rebellion risk
- Characters belong to a `Faction` which can have up to 4 privilege levels across 3 privilege types (noble, citizen, clergy)
- Faction privilege changes pause the game clock until confirmed; confirmation applies a temporary legitimacy malus
- NPC characters are assigned a random culture, the default religion for that culture, and a culture-appropriate random name on creation

#### Settlements
- Each settlement has: population, buildings, resources, rationing, market, research, events, terrain
- `populationSizeInternal` is a `Cumulator` that multiplies by `populationSizeChange` each tick
- Population growth/decline driven by health, homelessness, and immigration factor
- `generalProductivity` is a `Variable` modified by health (invLogit curve), happiness (invLogit curve), leader administration, and research/traits
- `happiness` and `health` are `TrendingVariable`s (slow to change)
- `support = happiness + localLegitimacy + diplomacyEffect - 1`; negative support accumulates in `totalRebellionSupport`; when ≥ 1, rebellion fires
- Rebellion replaces the leader with a new NPC copying the old leader's culture and religion, with a culture-appropriate random name; if the player loses all settlements, game over
- **`setLeader()` ordering**: `leader.addSettlement(this)` is called AFTER `rebellionSupport` is created, so cultural/religious trait modifiers targeting `rebellionSupport` are applied to the correct Variable instance

#### Resources
- 25+ resource types defined in `Resources` object
- Each has a `storageMultiplier` (storage capacity per storage building size unit)
- Resources with `cumulates: false` (housing, roads, religion, entertainment, tools) are "flow" resources — their `amount` is recalculated each tick, not accumulated
- `ResourceAllocator` (`settlement/allocation.js`) shares out all resources of a settlement together: buildings (producers before consumers), then citizens, then the market. Among equals, everyone gets the same proportion of what they want

#### Events
- An event is checked every `checkEvery` days (with some variance), and then has a `chance` of happening. Its `occur()` returns what happens: the text, the effects and the choices
- The effects are `SettlementBonus` objects, removed when the event ends. The `Temporary*Bonus` ones stay: they fade over their own duration, which is often years for a one-day event
- **How to write a new event**: see `src/game_logic/knowledge.md`
- Events can `forcePause` the game clock until the player makes a choice
- `EventChoice` / `ProbabilisticEventChoice` for player decisions
- Active events: all 15 settlement events are active for player settlements (see `createSettlementEvents()` in `events/index.js`); NPC settlements have none
- Global events: `HarvestEvent` fires every year, affects farm productivity and food prices

#### Market
- Each settlement has a `Market` with buy/sell proportions per resource
- `tradeFactor` (boosted by roads, never below 0) determines max trade volume and price spread, with diminishing returns
- `marketSellPriceFactor` = 0.65 + tradeFactor bonus (sell below ideal price)
- `marketBuyPriceFactor` = 1.35 - tradeFactor bonus (buy above ideal price)
- Bankruptcy (`bankrupt=1`) zeroes out buy amounts via `scaledMultiplication` modifier
- `netMarketIncome` feeds into the `treasury` of the settlement leader's faction via `SumAggModifier`

#### Research
- Research tree with 11 categories: agriculture, housing, woodcutting, charcoal, brewing, services, health, roads, mining, tools, military, productivity
- Research costs `research` resource (produced by Library)
- Unlocks buildings, building upgrades, and productivity bonuses
- Research is sequential within each category (must research earlier items first)

#### Terrain
- `NoTerrain`, `Farmlands`, `Woodlands`, `Marshlands`, `Mountains`
- Each applies `SettlementBonus` objects on construction (productivity modifiers, new buildings, max size changes)
- Marshlands: adds BogIronPit and PeatBog; Mountains: adds CoalMine

### Technical Architecture

#### Save/Load System (`save_load.js`)

> **Known not to work; the developer has said it does not need to yet (2026-12-17). Do not spend time fixing it, or treat it as a new bug, unless asked.** The points below describe the intended design. Loading currently fails because: `Variable` serialization keeps only base `Variable` fields, so subclasses lose theirs (e.g. `Timer.forceStops` and `Timer.every`, which makes `Game.init()` throw); many classes are missing from `CLASS_MAP` (e.g. `ResourceStorage`, `TrendingVariable`, newer events and bonuses); and `Storage` is saved under its display name (`"storage"`) because its static `name` overrides `constructor.name`. The existing Jest round-trip test only checks that nothing throws, so it does not catch this.

- `serializeObject()` does a deep walk, tracking circular refs via `WeakMap` (assigns `$id`)
- Circular references serialized as `{ $ref: id }`
- Each object serialized as `{ $type, $id, $data }`
- `CLASS_MAP` maps type names to constructors; `hasInit` controls whether `init()` is called after deserialization
- `SPECIAL_PROPS` (subscriptions, callbacks) are excluded from serialization — re-established by `init()`
- `Variable` has special serialization path that preserves `baseValue`, `currentValue`, modifiers
- After load, `game.init()` re-wires all subscriptions and restarts the timer

#### Subscription Cleanup
- `Variable._subscriptionSources` is a `WeakMap` tracking which subscriptions were created for which modifier/min/max sources
- `_addSubscriptionSource` / `_removeSubscriptionSource` manage this map
- `setModifiers()` (and so `removeModifier()`) unsubscribes from modifiers that are no longer used
- A `VariableModifier` listens to its variable only while something is subscribed to the modifier, so a dropped modifier leaves nothing behind, and it can be added back later
- `UIBase` components unsubscribe in `componentWillUnmount`
- `VariableComponent` handles prop changes via `componentDidUpdate` → `ingestProps`

## Development Guidelines

### Variable Display Philosophy

**`Variable` and its subclasses (`Cumulator`, `TrendingVariable`) are core to how the player understands the game.** Every `Variable` carries a full tooltip breakdown showing its base value, all modifiers, and their sources. This is the primary mechanism by which the player learns cause and effect.

**Rule: any number shown to the player should be a `VariableComponent` (or subclass) unless there is a specific reason it cannot be.**

**Rule: any numeric game-state value that can be a `Variable` MUST be a `Variable`.** Do not use plain JS numbers, plain object fields, or dicts to track game state that the player might want to inspect or that feeds into other calculations. If you find yourself writing `this.someNumber = 0` for a value that represents income, a rate, a count, or any other game quantity, stop and ask whether it should be a `Variable` instead. The answer is almost always yes.

- If a value is already a `Variable`, always render it with `VariableComponent` / `CumulatorComponent` / `TrendingVariableComponent`. Never extract `.currentValue` and display it as plain text.
- If a value is derived from Variables, make it a `Variable` whose modifiers are those Variables themselves. Don't copy their `currentValue` into a new one: that breaks the chain, so the player can't see where the number comes from, and it doesn't update.
- Plain text numbers (e.g. `{someVar.currentValue}`) are only acceptable for ephemeral UI state that has no meaningful breakdown (e.g. a button label showing a count that the player already understands).
- `CumulatorComponent` additionally shows the expected change per tick (`(+N)` / `(-N)`) — always prefer it over `VariableComponent` for `Cumulator` instances.
- **Never wrap a `VariableComponent` in a `CustomTooltip`.** This creates two overlapping tooltips. Instead, pass a `description` prop to `VariableComponent` — it is prepended (in italic) to the Variable's own tooltip.
- **Income and rate values must be Variables.** If a settlement earns gold from some mechanism (auto-sell overflow, tribute, trade), that income should be tracked as a `Variable` so it appears in the treasury tooltip breakdown and can be inspected by the player. Use `SumAggModifier` / `VariableModifier` chains to wire per-resource or per-settlement values up into the treasury `Cumulator`. Only use `addToTreasury()` (direct `baseValue` mutation) for genuinely one-off, irregular events (e.g. bandit tribute, nomad robbery) that cannot be modelled as a standing modifier.

### UI Style
- Use grey color for supporting text on white backgrounds
- Use alpha channel for supporting text on colored backgrounds
- Use grey for unselected items, black/bold for selected
- Minimize labels and headings where possible
- Group related UI elements into tabs (production, distribution, trading, research)
- `HTMLTooltip` for explanatory hover text (white background, right-aligned text)
- `CustomTooltip` wraps `HTMLTooltip` and accepts `Variable` instances, strings, or `{text, style}` objects
- **If a number can be displayed as a `Variable` (i.e. it is or can be wrapped in a `Variable` instance), it almost always should be.** This gives the player tooltip breakdowns for free. Examples: melee strength on the skirmish screen, bow strength, strategy skill, ground advantage — all should be `VariableComponent`, not plain text.
- **Never wrap a `VariableComponent` in a `CustomTooltip`.** This creates two overlapping tooltips. Instead, pass a `description` prop to `VariableComponent` — it is prepended (in italic) to the Variable's own tooltip. Use `CustomTooltip` only for things that are NOT already `VariableComponent`s.
- **Inline Variables in text**: when a log entry or message contains numbers that should be hoverable, use the `{ text: string, vars: { [key]: Variable } }` pattern. Put `{key}` tokens in the text string; the renderer replaces them with inline `VariableComponent`s. See `LogEntry` in `events/BattleUI.js` for the reference implementation.
- **Draggable modals**: use `DraggableModal`.

### Theme System (`theme.js`)
- Four themes selectable live during playtesting: **Parchment**, **Parchment Dark**, **Iron**, **Iron Slate**
- Theme is stored in `localStorage` under the key `'darkAgesTheme'` and persists across reloads
- `ThemeContext` (React Context) provides the current theme object to all components without prop drilling
- Class components access the theme via `static contextType = ThemeContext` (or `ComponentName.contextType = ThemeContext` after the class), then read `this.context` in `childRender()` / `render()`
- `App.js` owns the theme state, wraps the game in `<ThemeContext.Provider value={theme}>`, and renders theme-switcher buttons in the bottom toolbar
- Each theme object has: `id`, `label`, `description`, and a `colors` object with ~25 named tokens:
  - `pageBg`, `contentBg`, `contentBgAlt`, `contentBgHover` — background layers
  - `textPrimary`, `textMuted`, `textAccent` — text colours
  - `accent` — highlight/active colour (used for active HUD buttons, selected nav items)
  - `borderLight`, `borderMid`, `borderStrong` — border intensity levels
  - `hudBg`, `hudBorder` — HUD / toolbar backgrounds
  - `sidePanelBg`, `sidePanelBorder` — side panel backgrounds
  - `btnBorder`, `btnText`, `btnHoverBg` — button styling tokens
  - `warningBg`, `warningBorder`, `warningText` — warning banner colours
  - `modalBg`, `modalBorder` — modal overlay colours
- Exports: `THEME_LIST` (array), `getTheme(id)`, `ThemeContext`, `useTheme()` hook

### Code Style
- Keep Variable/Modifier pattern for all numeric game state
- Always pass an `explanation` string to `setNewBaseValue()` — it throws if missing
- Use `HTMLTooltip` / `CustomTooltip` for explanatory hover text
- Maintain separation between game logic (no React imports) and UI components
- `UIUtils.js` is the barrel re-export for the variable system — import from there in settlement/game code
- `config.js` holds global UI constants (currently just `buttonVariant: "outlined"`)
- **Keep code clean and object-oriented.** Avoid loose arrays of strings or plain-object dictionaries at module scope when the data belongs to a class. If a value is a property of a domain object (e.g. an icon belongs to a `Resource`), put it on the object. If a group of related constants belongs together (e.g. military unit data), create a dedicated class with static members rather than scattering them across unrelated files.
- **Always define default values for all instance fields in the base class constructor.** Never leave a field undefined on some subclasses but not others. If a field is only meaningful for certain subclasses, set it to a sensible default (e.g. `false`, `null`, `0`) in the base class so every instance has a consistent shape. This makes the codebase easier to reason about and prevents subtle bugs when code checks the field on an arbitrary instance.

## Current Development Focus
- Playtesting and balance tuning (all MVP features implemented)
- All settlement events are now active (previously commented out)
- Military system, battle system, and diplomacy are implemented
- Warning banner, game over, NPC AI all in place
- **AI job allocator** (`src/ai/`): Phase 1 of a piece-by-piece AI system. Stateless job allocator with configurable reward functions and a genetic algorithm trainer. See `src/ai/knowledge.md` and `plans/AI_planning/design.md` for details.

## Developer Notes & Planned Work

> The following sections are derived from `handwritten_notes.md`. The problems identified are likely real, but the proposed solutions may be imperfect. Do not implement anything here without confirming with the developer first — these are intentions, not specifications.

### Immediate / Short-Term Tasks

- **Move to character screen on first day**: ✅ **Implemented**. `Character` constructor calls `gameClock.forceStopTimer(reason)` when `isPlayer=true`. `checkTraitsComplete()` is called after every `addTrait`/`removeTrait`; releases the stop once all 5 trait groups are filled, re-applies if a trait is removed leaving a group empty.
- **Nomad events for population growth**: Add events where nomads arrive and can be taken in to boost immigration. (See Events section below for detail.)
- **Permanent game message log**: ✅ **Implemented**. `game.messageLog` is a permanent array of `{text, day}` entries. All messages go through `game.addGameMessage()`. A collapsible `MessageLogPanel` is shown below the 3-column layout in `GameUI`, toggled by a button.
- **Auto-sell excess goods to market**: ✅ **Implemented, bug-fixed, and fully reactive**. When storage is full and production overflows, excess is automatically sold at market sell price for **all** tradeable resources (no opt-in), up to the trade limit that normal sales have as well; the rest is lost, which is shown in red. Income flows through the Variable system: per-resource `marketResource.autoSellIncome` → `market.totalAutoSellIncome` → `faction.totalAutoSellIncome` (SumAggModifier) → `treasury` modifier. Visible in treasury tooltip and per-resource in the Trading tab **immediately** (no tick lag). **Bug 1 fixed**: `Cumulator.excessAmount` was always 0 because `aggregate()` used the already-clamped `expectedChange`. Fix: `aggregate()` now applies modifiers to `baseValue` directly without clamping. **Bug 2 fixed**: `autoSellIncome` was set imperatively once per tick (after treasury banked), causing a one-tick display lag. Fix: `autoSellIncome` is now a reactive Variable chain (`ResourceStorage.expectedExcess × marketSellPrice`). `expectedExcess` subscribes to `amount`/`supply`/`demand`/`totalStorage` and updates immediately. `Settlement.autoSellExcessGoods()` has been removed.
- **UIBase subscription bug**: ✅ **Fixed**. `UIBase` now supports a `addVariableGetters([{key, get}])` dynamic subscription mechanism. Getters are re-evaluated on every `componentDidUpdate`; if any variable identity changes, subscriptions are re-wired. `CharacterComponent` updated to use this pattern.

### Optimisation Notes

- **Round happiness, health, building productivity to 3dp**: ✅ **Implemented for building productivity**. `TrendingVariable` already rounds via `trendingRoundTo`. A `roundTo(3dp)` modifier at priority 200 is now added to every `ResourceBuilding.productivity` Variable in the `ResourceBuilding` constructor.
- **Bankruptcy state change is slow**: When `bankrupt` flips between 0 and 1, it triggers a cascade through all market `buyProp` Variables. Developer suggests examining via logging to find the bottleneck. Rounding to dp may help.

### UI Improvement Ideas

> These are design suggestions — do not implement without confirmation.

- **Tabulate the settlement view**: ✅ **Implemented**. `SettlementComponent` now renders three MUI tabs: Production (stats, buildings, rationing, resources), Trading (market) and Military. Research moved to top-level faction panel.
- **Move research into its own tab**: ✅ **Implemented**. Research is now a top-level `FactionResearchComponent` shown in the main panel when the "Research" button is clicked. Uses a shared faction research tree; bonuses propagate to all member settlements; cost drained proportionally from all settlements' research storage.
- Add Paradox-style warnings for homelessness, unemployment, rebellions, etc.
- **Browser-style back/forward navigation**: ✅ **Implemented**. `GameUI` maintains `_navHistory` array and `_navIndex`. `setSelected()` pushes to history (truncating forward). ← → buttons rendered above `MainUI`; disabled at history boundaries.
- **Hide research and market UI behind buildings**: ✅ **Implemented**. Trading tab shows "Build Roads to unlock trading" when Roads size = 0. Research is now faction-level (not per-settlement). Library gating not needed since research is no longer in the settlement view.
- **Add descriptions/tooltips to character and settlement variables**: ✅ **Implemented**. `CharacterComponent` wraps all skill/attribute `VariableComponent`s in `CustomTooltip` with descriptions. `SettlementComponent` Production tab wraps all stat variables in `CustomTooltip` with descriptions.
- Add descriptions/tooltips to character and settlement variables
- "Buy/sell now" button in market to immediately trade as much as possible from storage (developer notes this may be unbalanced)

### Balance Notes

> These are design concerns — do not implement without confirmation.

- **Trade exploit**: If building productivities differ significantly between settlements, trading will be preferred over production. Research bonuses should not be too aggressive, and trade should have penalties. This is a known potential exploit.
- **Tavern/entertainment should improve trade modifier**: Currently entertainment has no effect on `tradeFactor`. Developer intends to add this.

### Planned Content

> Do not add any of these without confirmation from the developer.

#### New Buildings (trivial to add)
- Cemetery
- Bathhouse
- Sculpture / Artist's Studio
- Sports field
- Coastal terrain: Fishing Wharf + higher raid chances

#### New Terrain
- **Coastal**: fishing wharf building, higher raid event probability

#### New Cultures & Traits
- Byzantine, Germanic, and Viking cultures are now implemented (see `character.js`)
- Religion system is now implemented: 6 religions with culture compatibility matrix
- More cultural/religious traits and balance tweaks (developer has notes on phone)

#### New Faction Features
- More faction privilege edits / laws (developer has notes on phone)
- Possible interest group mechanics

### Planned Events

> Do not implement without confirmation. These are rough ideas.

- **Blizzard**: increased coal demand, massively increased trade costs. Suggested implementation: `ModifySettlementVariableBonus` passing variable name; add/remove modifier to coal `idealAmount` (see `adjustCoalDemand`).
- **Rats in storage**: lose food; player may be able to mitigate somehow.
- **Landslide**: spend money or face unhappiness.
- **Warm spell**: happiness boost, less coal demand.
- **Merchant boom**: trade factor increase.
- **Hunting game surplus**: HuntingCabin productivity increase.
- **Dry hunting lands**: HuntingCabin significant decrease.
- **Local miracle**: happiness boost and immigration boost (immigration not yet implemented).
- **Court intrigue**: trials, corruption, noble dealings — affects legitimacy and happiness, depends on character abilities. (Partly implemented.)
- **Large group of nomads arrives**: choices — take them in, trade with them, send them away. Possibly force-pause. Risk of robbery triggering a follow-up event. Could be a one-time event.
- **Pestilence**: health loss, then choice to isolate (productivity hit) or lose more health. **Note from developer: the health penalty should NOT be temporary.** (Currently implemented as temporary — this may be a bug or design change.)
- **Bandit raid**: fight, pay off, or get raided.

#### Event System Improvements
- **Wolf attack**: make it depend on how much weaponry the settlement has available.
- **Fire event**: add a probabilistic outcome where high administration allows better building organisation. Add an `EventEffect` that permanently increases `checkEvery` (i.e. fire prevention improves after a fire).
- Add an `EventEffect` that changes the `chance` of an event.

### Next Up (MVP Priorities)

1. Basic character/RPG system
2. Basic combat system — bandit raids
3. Civilian and military rebellions — legitimacy system; low legitimacy + happiness triggers rebellions
4. Paradox-style warnings for homelessness, unemployment, etc.
5. Balance testing via automated tests — set up conditions and measure happiness
6. Save/Load system (code exists but does not work; not needed yet — see "Save/Load System" above)
7. UX improvements
8. Playtesting

### Later Builds

> Long-term ideas — do not implement without confirmation.

- Diplomacy system
- "Fake" AI settlements — characters that do combat/diplomacy but don't manage settlements
- Conditional variables — take a boolean or two variables to compare, return different results
- Building upkeep costs
- Food decay

### AI System (`src/ai/`)

Phase 1 is implemented. See `src/ai/knowledge.md` and `plans/AI_planning/design.md` for full details.

**Implemented (Phase 1 — job allocation):**
- `HeadlessRunner` — constructs `Game` headlessly (no React/DOM), advances ticks via `forceTick()`, reads reward metrics
- `allocateJobs(settlement, params)` — stateless greedy job allocator using a scoring formula with two tunable params per resource (`idealProductionPerCapita`, `resourceImportance`)
- Named reward functions ("moods"): `balanced`, `survivalist`, `expansionist`, `warlord`, plus individual metrics
- 36 training scenarios (4 terrains × 3 research levels × 3 populations)
- `runGA(options)` — genetic algorithm to tune params via fitness evaluation across training scenarios

**Planned (future phases):**
- Building construction AI (`buildingAllocator.js`)
- Research decision AI (`researchAllocator.js`)
- Event response AI (`eventResponder.js`)
- Live NPC AI hook in `settlement.js` (`aiController` property)

### Variable History / Plotting

> Design idea — do not implement without confirmation.

- Add short-term, long-term, and super-long-term history to key variables
- Plot them over time
- Snapshot explanations over time for debugging
- Resource buildings should show a productivity breakdown so the player can see the effect of terrain, crop blight, etc.

### Market: Buying Inputs Without Producing Them

> Design question — do not implement without confirmation.

- Currently, a settlement can only buy resources on the market if it also produces them (i.e. has the relevant building). The developer wants to allow buying inputs (e.g. iron) even without an iron mine. This would require changes to how market resources are registered.

## Known Bugs & Issues

> Found 2026-12-17 by running the real game code headlessly in a temporary harness (not the Jest suite). Fixed ones are struck through. Items marked **ask** may be intended or affect balance: check with the developer first.


### Moderate
- ~~**Subscription leak.**~~ Fixed 2026-12-17: removed modifiers now unsubscribe, and `SumAggModifier` reuses its modifiers. Changing a building's workers no longer adds subscriptions and takes ~0.5ms however often it is done. The leaked duplicates had been hiding notifications lost to the depth guard, so `Variable` now notifies again until its value settles (see `variable/knowledge.md`).
- ~~**Subscriber priority is unreliable.**~~ Fixed 2026-12-17: the default priority is 0, so the clock's priority 1000/999 subscribers run first as intended. One effect is that the day 1 population freeze now ends just before the day 2 population change instead of just after it.
- ~~**Selling off a stock loses a day of income.**~~ Fixed 2026-12-17: at a tick, everything that was shown during the day is banked before anything is shared out again (`settlement/allocation.js`).
- ~~**Event choices leak subscriptions**~~ Fixed 2026-12-17: choices are made once each time an event happens, and stop listening to the leader's skills when it ends.
- ~~**Pestilence was too harsh.**~~ Fixed 2026-12-17: the damage is now the larger of the roll and the minimum of its severity, instead of their sum.
- ~~**Archers couldn't be hurt in melee.**~~ Fixed 2026-12-17: the fighters fall first, and the casualties that are left over are archers, on both sides.
- **The game can freeze for over 10 seconds on one day**: seen on day 12 with 60 people, 50 food and a local miracle. Population, rations and happiness keep changing each other, with about 60,000 recalculations. Not caused by the events themselves. Since the rework of `settlement/allocation.js` such loops are limited to 20 passes per change of what a settlement uses: the slowest of 2400 days near starvation took about 0.3 s, and 12 villages like this one at most 0.1 s. The day of 10 seconds itself hasn't been reproduced, before or after. The developer is not worried that such loops don't settle within a day: they can carry on over the next days. A limit on the number of calculations is enough, so don't try to make them converge exactly.

- **On the first day, trying a ration and putting it back can ruin a new village** (**ask**): set the food ration to 0 and back to 1 in a new game, and productivity stays at about 0.25 instead of 0.78. Health and happiness jump to their final values on day 1, also through zero, and then there is too little food to recover. In `game.test.js`.
- **The NPC accepts the wrong trades**, until the new rule in `plans/npc_trade_acceptance.md` is built: the design says that it gives what it makes easily for what it makes badly, but `npcWillAcceptTrade()` does the opposite. It takes food, of which it has plenty, for iron, which it hardly makes. The example code in the design document has the same mistake. In `diplomacy.test.js`.
- **The player is shown wrong chances if a skill pushes them above 100% or below 0%**: `getProbabilities()` limits the chance to 0-1 and `rollSuccess()` doesn't. At 150%, a major success is shown as 33% but is 49.5%. In `rolling.test.js`.
- **The population can go below 0**: events that kill people (fire, wolves, bandits) don't stop at 0, and a village near 0 that starves then has -4 people, with production below 0. Found by the random games in `src/playtest/` (seed 39, day 50, before the rework of goods).

### Minor
- A tooltip can be out of date: if the base value of a Variable changes but the result doesn't, it still shows the old base value (e.g. changing how much to buy while bankrupt). In `variable/variable_display.test.js`, like the next four.
- The "(+5)" of a `Cumulator` is wrong if its base value changes while it stays at its maximum, and is 0 at first if it is created with modifiers.
- A `TrendingVariable` with only `trendingSpeed` goes down slowly but up at once. Happiness and health have two speeds, so only the tutorial uses this.
- A `VariableComponent` that gets another Variable keeps showing the old one until it is rendered again, e.g. after choosing another settlement.
- ~~On the first day, health doesn't jump all the way when rations change (1.315 instead of 1.375), until the next day.~~ Fixed 2026-12-17 by sharing out all resources in one pass.
- In a Custom Scenario, buildings that the preset doesn't mention (library, hunting cabin) are shown as "None" but have size 1, and the slider of the hunting cabin goes to 6 where the maximum is 3. In `ScenarioSelectUI.test.js`.
- `Timer.unforceStopTimer()` with a reason that isn't there makes a running clock tick twice as fast. Nothing does this now. In `timer.test.js`.
- If two things force the clock to stop at the same time, it doesn't start again by itself after both are done: the player has to press play.
- A `Character` created with an existing `faction` throws (`setFaction()` runs before `factionTraits` exists), and `setFaction()` doesn't remove the character from the old faction's members. Changing to another faction later throws too, as the traits of the old one are removed twice (in `character_traits.test.js`).
- `ChangePopulationBonus` starts from `currentValue`, so the growth of that day is counted twice.
- `src/ai/jobAllocator.js` ignores a building's `efficiency`, so after the "Using the shavings" research it overestimates the wood that a charcoal kiln needs.
- A settlement's population can flip between two values once at an integer boundary: one person fewer means larger rations, and so one person more.
- Found by the random games in `src/playtest/` (each is in `src/playtest/knownProblems.js`):
  - On the Mountains a settlement has two coal mines: every settlement gets one, and the terrain adds another. `getBuildingByName()` only finds the first, so an event that changes the size of the coal mine only changes that one.
  - Adding up ration steps of 0.1 can leave a ration at 0.9999999999999999. "More" is then allowed, but the change to 1 is below what `Variable` notices, so nothing happens.
  - (**ask**) Effects on happiness, health, legitimacy, the skills, the trade factor and the wanted rations are applied in the order in which they were added, so later multiplications change them: "Legitimacy changed by -8%" of a trait gave -2%, "Trade factor changed by 0.3" gave 0.24.
  - (**ask**) Texts don't say that goods are lost: an upgrade or downgrade destroys a stock (a downgraded toolmaker destroyed 281 iron tools), and a disarmed soldier's weapons are lost if the storage is full. When an event kills people and soldiers have to be disarmed, the text only mentions the deaths.
  - The tooltip of the population change on day 0 can miss its line "Maxed with day 1 pop freeze", e.g. after demolishing the mud huts in a new game.

## Unit Testing Ideas

### Variable System
- `Variable` recalculates correctly after `setNewBaseValue`
- `Variable` respects `min`/`max` bounds
- `Variable` does not call subscribers when value change is below epsilon
- `Variable` unsubscribes correctly; no memory leaks after `removeModifier`
- `VariableModifier` all types: addition, subtraction, multiplication, division, exponentiation, invLogit, scaledAddition, scaledMultiplication, min, max, roundTo, castInt
- `VariableModifier` `scaleValue()` with offset, bias, exponent combinations
- `Cumulator` banks value on timer tick; `expectedChange` is correct
- `TrendingVariable` trends toward target at correct speed; `forceResetTrend` snaps immediately
- `AggregatorModifier` / `SumAggModifier` correctly sums a list of variables
- `ListAggModifier` correctly navigates key paths to find variables
- Subscription priority ordering is maintained after add/remove
- Circular subscription chains do not cause infinite recursion (depth guard)

### Settlement
- `ResourceStorage.oneOffDemand()` reduces `baseValue` correctly
- Building `canBuild()` returns false when resources insufficient
- Building `build()` deducts correct resources
- Building `upgrade()` / `downgrade()` correctly swaps output resource and input resources
- `Settlement.adjustJobs()` assigns workers to highest-priority buildings
- `Settlement.adjustJobs()` removes workers when population drops
- `Settlement.rebel()` replaces leader and calls `handleRebellion`
- Population growth/decline rates are within expected bounds
- Happiness/health trending variables respond correctly to ration changes

### Events
- `Event.triggerChecks()` fires when `checkEvery` ticks have elapsed
- `Event.isActive()` / `daysLeft()` return correct values
- `Event.fire()` applies bonuses to settlement
- `Event.end()` removes bonuses from settlement
- `ProbabilisticEventChoice.roll()` returns correct effects for each roll outcome
- `HarvestEvent` fires every year and modifies farm productivity and food price
- `CropBlight` choice "Destroy some fields" reduces farm size and halves duration
- Event ban (`setEventBan`) prevents re-firing within ban period

### Characters & Factions
- `Character.addTrait()` activates bonus on all settlements
- `Character.removeTrait()` deactivates bonus on all settlements
- `Character.changeCulture()` swaps cultural traits correctly; resets religion to new culture's default if old religion is incompatible
- `Character.changeReligion()` swaps religious traits correctly
- `Faction.changePrivilegeTentatively()` pauses game clock
- `Faction.confirmPrivilegeChanges()` applies legitimacy malus and unpauses
- `Faction.getNumPrivileges()` returns correct total
