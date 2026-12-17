# Game Logic

Core game systems and mechanics. All files in `src/game_logic/`.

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
| `game.js` | `Game` class — top-level orchestrator; accepts optional scenario config |
| `scenarios.js` | Scenario definitions (plain data objects, no game class imports) |
| `ScenarioSelectUI.js` | Scenario selection screen shown before game starts |
| `diplomacy.js` | `TradeAgreement` class + `npcWillAcceptTrade()` (§5). Once a year both sides deliver; if either lacks its goods, nothing is exchanged and the agreement is cancelled. Goods that don't fit in a full storage are lost. Tested in `diplomacy.test.js`. Kept separate from `game.js` to avoid circular imports. |
| `timer.js` | `Timer` extends `Variable`; drives all ticks via `setInterval` |
| `seasons.js` | Season constants; `daysInYear = 12` |
| `rolling.js` | Probabilistic roll helpers |
| `character.js` | `Character`, `Culture`, `Trait`, `Faction` |
| `characterUI.js` | `CharacterComponent`, `FactionComponent`, `FactionResearchComponent`, `ChoiceComponent` |
| `playerActions.js` | Everything the player can do and when it is allowed, see "Player Actions" |
| `playerActions.test.js` | Every action, allowed and refused |
| `diplomacyUI.js` | `DiplomacyComponent` — trade agreements and proposals |
| `events.js` | `Event` hierarchy + all concrete event types |
| `logger.js` | Singleton `Logger` + `LoggerComponent` debug inspector |
| `save_load.js` | JSON serialization/deserialization with circular-ref tracking |
| `UIBase.js` | Base React class component with Variable subscription wiring |
| `UIUtils.js` | Re-export barrel for the variable system |
| `utils.js` | `titleCase`, `roundNumber`, `HTMLTooltip`, `CustomTooltip` |
| `config.js` | Global UI config (`buttonVariant: "outlined"`) |
| `theme.js` | Theme system: `ThemeContext`, four themes, colour tokens |
| `gameUI.js` | Top-level 3-column layout component |
| `hud.js` | HUD: timer, harvest quality, play/pause/next-day, treasury |
| `mainUI.js` | Main panel: renders Settlement or Character view |
| `sidePanelUI.js` | Side panel: navigation list |
| `TutorialUI.js` | In-game tutorial / how-to-play page (📖 How to Play in side panel) |
| `game_logic.test.js` | Broader game logic tests: variables, rebellion, save/load round-trip |
| `scenario_debug.test.js` | Smoke test: constructs all scenarios, checks no ERROR logs |
| `character_culture.test.js` | Culture/religion trait activation, name lists, compatibility |

---

## `playerActions.js` — Player Actions

Everything the player can do, with the rule for when it is allowed. No React in it, so that the UI and other ways to play (like a command line) share it. **New things that the player can do belong here**, not in a button.

```js
playerActions.build.can(game, { settlement, building })  // { allowed: false, reason: 'You need 12 more wood' }
playerActions.build.do(game, { settlement, building })   // Same answer. Only does it if it is allowed.
```

Arguments are the game's own objects, not their names. All actions:

| Actions | Arguments besides `game` |
|---|---|
| `play`, `pause`, `nextDay`, `readMessage` | |
| `build`, `demolish`, `upgrade`, `downgrade` | `settlement, building` |
| `addWorkers`, `removeWorkers` | `settlement, building, amount = 1` (does as many as possible) |
| `setAutoAssign` | `settlement, on` |
| `changeRation` | `settlement, resource, change` (1 is a full ration) |
| `buy`, `sell` | `settlement, resource, amount` (per inhabitant per day, added to the current amount) |
| `proposeTrade` | `settlement` (the NPC's), `offerResource, offerAmount, requestResource, requestAmount` (per year) |
| `cancelTrade` | `agreement` |
| `arm`, `disarm` | `settlement, unit, amount = 1` |
| `research` | `research` |
| `chooseTrait`, `choosePreset`, `chooseCulture`, `chooseReligion` | `character` and `trait`, `preset`, `culture` or `religion` |
| `changePrivilege`, `confirmPrivileges` | `faction`, and `privilege, change` (1 or -1) for the first |
| `renameSettlement`, `renameCharacter`, `renameFaction` | `settlement`, `character` or `faction`, and `name` |
| `chooseForEvent` | `event, choice` (the name of one of `getEventChoices(event)`) |
| `battleMove`, `closeBattleReport` | `event`, and `move` (one of `getBattleMoves(event)`) for the first |

- After the game is over, and during a battle until its report is closed, only reading messages and the battle actions are allowed
- Unread messages don't block anything here, though in the UI they cover the screen
- Event and battle buttons (in `events.js`) don't use these actions yet. Everything here that depends on `events.js` is in one section

---

## `game.js` — Game Class

### Key Properties
- `this._scenario` — the scenario config object passed to the constructor (or `null`)
- `this.npcCharacter` — NPC character stored on game instance (for auto-research subscription)
- `this.warningsShown` — `Set` tracking which first-time warnings have been shown (keyed by `warningType_settlementName`)
- `this.isGameOver` — boolean; set to `true` when player loses all settlements
- `this.tradeAgreements` — array of active `TradeAgreement` instances (max 2)

### Module-level constants
- `EVENT_CLASS_MAP` — maps event class name strings to constructors (for `forceEventsOnDayOne` lookup)
- `ALL_TRAIT_CLASSES` — flat array of all trait constructors from all 5 trait group arrays (for `playerTraits` name lookup)

### Construction
Constructor signature: `constructor(scenario)` — `scenario` is an optional plain config object from `scenarios.js`.

1. Creates `gameClock` (`Timer`, 800ms per tick, `daysInYear=12`)
2. Reads `startingPopulation` from scenario (default 37) and `startingTreasury` (default 10)
3. Creates `playerCharacter` (Celtic culture, `isPlayer: true`)
4. Creates NPC character with randomized traits
5. Creates two `Settlement` instances (Village 1 = Marshlands, Village 2 = Farmlands)
6. Sets the starting value of `game.treasury` from the scenario. `game.treasury` and `game.bankrupt` are getters for the player's faction (see "`Faction` — Treasury")
7. Creates `HarvestEvent` as the only global event
8. Calls `initEvents()` to fire any events that should fire immediately
9. If `scenario` provided, calls `_applyScenario(scenario)`
10. Sets up day-1 behaviour (see below)

### Day-1 Behaviour
Several subscriptions and modifiers are added unconditionally at construction time (regardless of scenario):

**Direct snap subscriptions on `happiness` and `health`**: For each settlement, a callback is subscribed directly to `s.happiness` and `s.health` at priority 1000. Whenever either variable recalculates (triggered by any modifier change — rationing, workers, events, etc.), the callback calls `forceResetTrend()` to snap `trendingValueAtTurnStart` to the new target immediately. This means any UI change the player makes before pressing Play is reflected instantly in the displayed health/happiness values, as if the settlement had always been in that state. A re-entrancy guard (`snappingHappiness` / `snappingHealth` boolean flags) prevents `forceResetTrend()` from re-triggering itself. Both subscriptions are removed on day 2.

**Priority 1000 — `snapTrendsOnDayOne`** (timer subscription): fires on tick 1 only. Calls `forceResetTrend()` on all settlements' `happiness` and `health` after all supply/demand calculations have run for the first tick.

**Priority 999 — `restoreOnDayTwo`** (timer subscription): fires on tick 2 only, then unsubscribes itself, `snapTrendsOnDayOne`, and all direct snap subscriptions from `happiness`/`health`. Also removes the population freeze modifiers.

**Population freeze**: `min` and `max` modifiers (both clamping to 1.0) are added to each settlement's `populationSizeChange` at construction time. This prevents any population change on day 1. Both modifiers are removed by `restoreOnDayTwo` on tick 2.

**`TrendingVariable` is not modified**: the snap behaviour is entirely implemented in `game.js` via subscriptions and `forceResetTrend()`. `TrendingVariable.trend()` behaves normally at all times.

### `_applyScenario(scenario)`
Called at the end of the constructor when a scenario is provided. All game systems are fully wired before this runs. Steps (in order):

1. **Starting resources** — for each `[resourceName, amount]` in `scenario.startingResources`, finds the matching `ResourceStorage` and calls `rs.amount.setNewBaseValue(baseValue + amount)`
2. **Building sizes** — calls `building.forceNewSize(targetSize)` for each entry in `scenario.startingBuildingSizes`; also sets `building.unlocked = true` if size > 0
3. **Building upgrades** — calls `building.upgrade(resourceStorages, force=true)` sequentially up to the specified upgrade index for each entry in `scenario.startingBuildingUpgrades`
4. **Pre-research** — for each name in `scenario.preResearched`, sets `item.researched = true` on the faction tree item and calls `settlement.activateBonus()` for each bonus on the matching settlement research item
5. **Pre-arm soldiers** — calls `settlement.armSoldiers(unitResource, count)` for each entry in `scenario.startingArmy` (weapon resources must already be in storage from step 1)
6. **Player traits** — if `skipTraitSelection`, fills all 5 trait groups using `scenario.playerTraits` names (looked up case-insensitively) or falls back to first available trait in each group
6b. **Player religion** — if `scenario.playerReligion` is set, looks up the religion class by name across all Religion subclasses and calls `playerCharacter.changeReligion(new ReligionClass())`
7. **Bandit raid ban** — if `scenario.banditRaidBanDays !== null`, sets `banditRaidEvent.bannedUntil`
8. **Force events on day 1** — adds a priority-998 timer subscription that fires on tick 1, directly calls `event.fire()` for each named event class
9. **Research rate multiplier** — adds a multiplication modifier to Library `productivity` (if Library exists)
10. **General productivity bonus** — adds a multiplication modifier to `playerSettlement.generalProductivity`
11. **Legitimacy bonus** — adds an addition modifier to `playerCharacter.legitimacy`
12. **Event ban until day N** — sets `event.bannedUntil = scenario.eventBanUntilDay` on all player settlement events where the new ban is longer than the existing one
13. **Starting labour time** — if `scenario.startingLabourTime != null`, sets the labour time `ResourceStorage` base value to the specified amount (500 = intended, 1000 = easy)

After `_applyScenario` returns, the constructor immediately calls `this.settlements[0].adjustJobs()` to auto-staff any pre-built buildings before the player hits Play. This only runs when a scenario is provided (i.e. never for the bare default new game).

### `init()` — Post-Load Re-wiring
Called after `loadGame()`. Order matters:
1. Stops game clock
2. Calls `bankrupt.init()`, then each settlement's `init()`, then `treasury.init()`
3. Re-subscribes game clock to `triggerChecks()`
4. Re-subscribes treasury to bankruptcy check
5. Re-initializes events
6. Restores UI state references
7. Restarts game clock

### `triggerChecks()`
Called every tick. Iterates `globalEvents` and calls `event.fire()` if `eventShouldFire()` returns true.

### `addGameMessage(message)`
Pushes `message` to both `gameMessages` (transient modal queue) and `messageLog` (permanent log with `{text, day}` entries). All game messages should go through this method.



### `handleRebellion(settlement, goldTaken)`
Calls `addGameMessage()` with rebellion text. If `playerCharacter.settlements.length === 0`, calls `addGameMessage()` with game-over text, calls `gameClock.forceStopTimer("game over")`, and sets `isGameOver = true`.

### Known Issues
- `init()` re-subscribes the game clock to `triggerChecks()` but the constructor does not — so after load there is a subscription but before load there is none (events only fire via `triggerChecks()` called from `Settlement` constructor indirectly via timer)
- Day-1 snap/freeze subscriptions are not serialized — after loading a save, they will not be present (this is acceptable since day 1 has already passed)

---

## `scenarios.js` — Scenario Definitions

Imports building, resource, terrain, trait, event, and research classes so all string literals are replaced with class-based references. Renames are caught at import time rather than silently breaking at runtime.

### Exports
- `SCENARIOS` — object keyed by scenario id (`newGame`, `testScenario`, `banditRaid`)
- `SCENARIO_LIST` — `Object.values(SCENARIOS)` array
- `TERRAIN_OPTIONS` — array of `{ id, label, description }` for the terrain picker
- `DIFFICULTY_PRESETS` — `intended` and `easy` preset objects
- `DIFFICULTY_SLIDER_LIMITS` — min/max/step/default for each difficulty slider

### `testScenario`
Mid-game playtest scenario used as the **base** for Custom Scenario mode. Provides buildings, research, army, and traits. `ScenarioSelectUI` spreads this into the final config when Custom Scenario is selected, then overwrites the fields the player has customised. `banditRaid` is defined as `{ ...testScenario, forceEventsOnDayOne: [BanditRaid.name], banditRaidBanDays: 0 }`.

### Scenario Shape
See the top-level `knowledge.md` Scenario System section for the full field reference.

### Class-Based References (no raw strings)
All name strings in scenario data are derived from class static properties:

- **Buildings**: `Farm.name`, `Housing.name`, `LumberjacksHut.name`, etc. (imported from `settlement/building`)
- **Resources**: `Resources.wood.name`, `Resources.ironSpears.name`, etc. (imported from `settlement/resource`)
- **Terrain**: `Marshlands.name`, `Farmlands.name`, etc. — JS class `.name` property (imported from `settlement/terrain`)
- **Traits**: `new MilitaryUpbringing().name`, `new Strategic().name`, etc. — names set in constructor (imported from `character`)
- **Research**: `Research.tree.military[0].name`, `Research.tree.housing[0].name`, etc. — index into the reference tree (see below)
- **Events**: `BanditRaid.name` — JS class `.name` property (imported from `events`)

### `Research.tree` — Reference Tree for Name Lookups
`Research.tree` is a module-level constant assigned in `research.js` after `createResearchTree()` is defined:
```js
Research.tree = createResearchTree();
```
It is used **only for name lookups** (e.g. `Research.tree.tools[1].name === "Iron Tools"`). Never mutate it — each game creates its own fresh tree via `createResearchTree()` so that `researched` state is independent per game.

---

## `ScenarioSelectUI.js` — Scenario Selection Screen

React class component shown before the game starts. Two top-level modes selectable via card buttons:
1. **New Game** — standard start with terrain selector, always-visible difficulty preset buttons, and collapsible advanced sliders
2. **Custom Scenario** — full playtest builder; load a preset then tweak everything via collapsible sections

### Design rule
No loose string literals for building names, resource names, or research names. Uses `Building.name` static properties, `Resources.x.name`, `Research.tree.category[i].name`, and `MilitaryUnits.meleeUnitNames`/`bowUnitNames`.

### Props
- `onStart: (scenarioConfig) => void` — called when player clicks "Begin"

### State
- `selectedId` — `'newGame'` or `'customScenario'`
- `difficulty` — New Game difficulty values (from `difficultyFromScenario`)
- `activePreset` — `'intended'` | `'easy'` | `null` (null when sliders diverge from any preset)
- `difficultyOpen` — boolean; controls collapsible advanced difficulty sliders
- `custom` — Custom Scenario field values (from `customFromScenario`); includes `startingBuildingSizes`, `startingBuildingUpgrades`, `preResearched`, `startingArmy`
- `customPreset` — `'testScenario'` | `'banditRaid'` | `null`
- `customSections` — `{ popTreasury, terrain, buildings, research, army, resources, events, difficultyMods }` booleans

### Key Methods
- `applyPreset(presetId)` — loads a `DIFFICULTY_PRESETS` entry into `difficulty` state (preserves current terrain)
- `setDifficultyField(field, val)` — updates one field in `difficulty`; clears `activePreset` unless field is `playerTerrain`
- `loadCustomPreset(presetId)` — loads a `SCENARIOS` entry into `custom` state via `customFromScenario`
- `setCustomField(field, val)` — updates one field in `custom`; clears `customPreset`
- `setCustomResource(resourceName, val)` — updates one entry in `custom.startingResources`
- `setCustomBuildingSize(buildingName, val)` — updates one entry in `custom.startingBuildingSizes`
- `setCustomBuildingUpgrade(buildingName, upgradeIndex)` — sets upgrade index (-1 = none) in `custom.startingBuildingUpgrades`
- `toggleCustomResearch(researchName)` — adds/removes research name from `custom.preResearched`
- `setCustomArmyUnit(unitName, val)` — updates one entry in `custom.startingArmy`
- `toggleCustomEvent(eventName)` — adds/removes event name from `custom.forceEventsOnDayOne`
- `toggleCustomSection(section)` — toggles a collapsible section open/closed
- `buildFinalConfig()` — builds the final scenario config object to pass to `onStart`

### `buildFinalConfig()` logic
- **New Game**: spreads `SCENARIOS.newGame`, then overwrites all difficulty fields from `difficulty` state
- **Custom Scenario**: spreads `SCENARIOS.testScenario` (structural base), then overwrites all custom fields including `startingBuildingSizes`, `startingBuildingUpgrades`, `preResearched`, `startingArmy`; `id` is set to `'customScenario'`

### Helper functions (module-level)
- `difficultyFromScenario(scenario, currentTerrain)` — extracts difficulty fields from a scenario object
- `customFromScenario(scenario)` — extracts all custom fields (including buildings/research/army) from a scenario object
- `toSliderValue(field, value)` / `fromSliderValue(field, sliderVal)` — convert between `null` and slider numeric values

### Module-level data constants (no raw strings)
- `CUSTOM_BUILDINGS` — array of `{ cls, label, maxSize, upgrades: [{label, index}] }` for all 19 buildable buildings; upgrade labels use `Housing.woodenHuts`, `Roads.gravelPath`, `Toolmaker.ironBlacksmith`, etc.
- `CUSTOM_RESEARCH_CATEGORIES` — array of `{ label, items }` using `Research.tree.category` arrays for name lookups
- `CUSTOM_ARMY_UNITS` — derived from `MilitaryUnits.meleeUnitNames` + `MilitaryUnits.bowUnitNames`
- `EDITABLE_RESOURCES` — array of `{ key: Resources.x.name, label, max }` for all non-military tradeable resources + weapon stocks

### New Game Panel (`DifficultyPanel`)
- **Terrain selector** (always visible)
- **Difficulty preset buttons** (always visible): Intended / Easy — clicking applies all preset values
- **Collapsible advanced sliders** (`CollapsibleHeader` toggle, shows "custom" badge when presets diverge):
  - Sliders: Starting gold, Event grace period, Starting labour time, Battle casualty death rate, Research rate bonus, Productivity bonus, Legitimacy bonus
  - Checkboxes: Decent first year harvest, Auto-fill traits

### Custom Scenario Panel (`CustomScenarioPanel`)
Collapsible sections (all toggled via `CollapsibleHeader`):
- **Load Preset**: buttons for `testScenario` and `banditRaid` presets
- **Population & Treasury** (default open): population, treasury, labour time sliders + checkboxes
- **Settlement Terrain** (default open): `TerrainSelector`
- **Buildings** (default collapsed): size slider per building (0–maxSize) + upgrade pill buttons when size > 0; uses `CUSTOM_BUILDINGS`
- **Research** (default collapsed): pill-toggle checkboxes grouped by category; uses `CUSTOM_RESEARCH_CATEGORIES`
- **Army** (default collapsed): soldier count sliders per unit type; uses `CUSTOM_ARMY_UNITS`
- **Starting Resources** (default collapsed): sliders for all editable resources; uses `EDITABLE_RESOURCES`
- **Force Events on Day 1** (default collapsed): checkboxes for all 8 forceable events + bandit raid ban period slider
- **Difficulty Modifiers** (default collapsed): battle casualty death rate, research rate bonus, productivity bonus, legitimacy bonus, event grace period

### Helper components
- `CollapsibleHeader` — clickable header with ▲/▼ toggle and optional badge
- `DifficultySlider` — labelled MUI `Slider` with formatted value display and optional hint text
- `TerrainSelector` — pill-button row for selecting terrain from `TERRAIN_OPTIONS`
- `UpgradeButton` — pill button for selecting a building upgrade level

---

## `timer.js` — Timer

`Timer extends Variable`. The `currentValue` is the current tick count (day number).

### Key Properties
- `every`: milliseconds between ticks
- `timerNumber`: static counter for debugging
- `timeTranslator`: function mapping tick count → `{day, season, year, text}`
- `translatedTime`: result of last `timeTranslator` call (updated before `setNewBaseValue`)
- `forceStops`: array of reason strings; timer won't run while non-empty

### Methods
- `startTimer()` / `stopTimer()`: start/stop `setInterval`
- `forceStopTimer(reason)` / `unforceStopTimer(reason)`: add/remove from `forceStops` array; used by events and faction privilege changes to pause the game
- `forceTick()`: manually advance one tick (used by "Next Day" button); respects `forceStops`
- `killTimer()`: stops and clears all subscriptions

### Game Clock Translation
```js
year = parseInt(value / 12) + 1
day = value - (year - 1) * 12 + 1   // 1-indexed, 1..12
season = seasons[parseInt((day-1)*4/12)]  // spring/summer/autumn/winter
```
With `daysInYear = 12`, each season is exactly 3 days.

### Known Issues
- `Timer.timerNumber` is a static counter that increments every time a `Timer` is constructed, including dummy timers in `default_buildings.js` — the counter is not meaningful
- `stopTimer()` checks `!this.isForceStopped()` before clearing the interval, so if force-stopped, `stopTimer()` is a no-op — this means `unforceStopTimer` must restart the timer manually (which it does via `this.started = false; this.startTimer()`)

### Developer Notes
- **Force-stop on first day**: ✅ **Implemented**. `Character` constructor calls `gameClock.forceStopTimer(reason)` when `isPlayer=true`. `checkTraitsComplete()` is called after every `addTrait`/`removeTrait`; it releases the stop once all 5 trait groups are filled, and re-applies it if a trait is removed leaving a group empty.

---

## `seasons.js`

```js
export const daysInYear = 12;  // IMPORTANT: not 365
export const seasons = ['spring', 'summer', 'autumn', 'winter'];
```

`seasonToTempFactor(season)`: returns -1 (winter), 0 (spring/autumn), 1 (summer). Used for coal demand adjustment.

---

## `rolling.js` — Dice System

Four outcomes: `majorSuccess`, `success`, `failure`, `majorFailure`.

### `rollSuccess(successChance, majorModifier=0.33)`
- Roll < `successChance * majorModifier` → major success
- Roll < `successChance` → success
- Roll - successChance < `(1-successChance) * majorModifier` → major failure
- Otherwise → failure

### `getProbabilities(successChance, majorModifier)`
Returns object with probability of each outcome. Used in event choice tooltips.

### `successToNumber(successFailure, majorModifier=0.5)`
Maps outcomes to numbers: majorSuccess=1+m, success=1, failure=-1, majorFailure=-1-m.

### `successToQualityText(successFailure)`
Maps to: 'great', 'good', 'poor', 'very poor'. Used in HUD harvest display.

### `chooseRandomly(array)`
Returns a random element. Used for NPC trait randomization.

### Known Issues
- *(none remaining — `compare()` dead code removed)*

---

## `character.js` — Characters, Cultures, Traits, Factions

### `Character`
Constructor props: `name`, `culture`, `religion`, `isPlayer`, `gameClock`, `diplomacy`, `strategy`, `administration`, `randomizeTraits`, `faction`, `factionName`.

Key Variables:
- `legitimacy` (startingValue: 0.1) — affects settlement local legitimacy
- `diplomacy`, `strategy`, `administration` — skill Variables
- `administrativeEfficiency` = 0.9 + 0.3 × administration — multiplied into settlement `generalProductivity`

Trait groups (each holds one trait at a time):
- `childhoodTrait`: NobleUpbringing, MilitaryUpbringing, MerchantUpbringing, PeasantUpbringing
- `abilityTrait`: SmoothTalker, Intelligent, Strategic
- `personalityTrait`: Witty, Careful, Brave
- `fameTrait`: JoustingChampion, Orator, Officer, PoliticalVeteran, SuccesfulMerchant
- `trinketTrait`: Regalia, Ledger, Sword

`TraitScaler = 0.1` — base unit for skill bonuses from traits.

`_nameIsDefault`: boolean flag on `Character`, initialized to `true`. Set to `false` when the player manually edits the character's name in `CharacterComponent`. Used by `changeCulture()` to decide whether to auto-rename.

`changeCulture(culture)`: deactivates old cultural traits, activates new ones; if the current religion is no longer compatible with the new culture, resets religion to the new culture's default. **Auto-rename on culture change**: if this is an actual culture change (not the initial assignment at construction — detected by `!!this.culture` before the change), and `this._nameIsDefault` is `true`, the character is renamed to a random culture-appropriate name via `getRandomCharacterName(this.culture)`. Similarly, each owned settlement with `settlement._nameIsDefault === true` is renamed via `getRandomSettlementName(this.culture)`. The `_nameIsDefault` flag is NOT cleared after auto-rename — further culture changes will keep renaming until the player manually edits the name.

`changeReligion(religion)`: deactivates old religious traits, sets `this.religion`, activates new religious traits on all current settlements.

### `Culture` (abstract)
Subclasses: `Celtic`, `Roman`, `Byzantine`, `Germanic`, `Viking`. Each defines `getTraits()` returning a list of `Trait` objects.

**Celtic traits**: elected kings (legitimacy ×0.95), druidic traditions (Apothecary ×1.25, health ×1.03), foresters (LumberjacksHut ×1.15, HuntingCabin ×1.1)

**Roman traits**: dying empire (legitimacy ×0.95), obsolete military tactics (strategy ×0.85), academic traditions (Library ×1.2), roman plumbing (health ×1.05), rhetorical training (diplomacy ×1.1)

**Byzantine traits**: state bureaucracy (admin +0.15), merchant civilisation (tradeFactor ×1.2), incessant infighting (rebellionSupport ×1.5)

**Germanic traits**: modern tactics (strategy ×1.15), bane of the empire (legitimacy +0.05), barracks emperors (rebellionSupport ×2.0), hunters (HuntingCabin ×1.2), good brewers (Brewery ×1.15), decentralised administration (admin ×0.9)

**Viking traits**: warrior society (strategy ×1.25, generalProductivity ×0.93), legitimacy through blood (legitimacy −0.08), feared (tradeFactor ×0.8), weaponsmiths (WeaponMaker ×1.35)

`Cultures` export: `{ Celtic, Roman, Byzantine, Germanic, Viking }`.

### `Religion` (abstract)
Parallel to `Culture`. Each subclass defines `getTraits()` returning a list of `Trait` objects. Traits are activated/deactivated on the character exactly like cultural traits.

Subclasses: `CelticPagan`, `GermanPagan`, `Christianity`, `RomanPagan`, `CelticChristianity`, `NorsePagan`.

**CelticPagan traits**: personal gods (happiness ×1.05), decentralised religion (Church ×0.85)

**GermanPagan traits**: personal gods (happiness ×1.05), decentralised religion (Church ×0.85) *(identical to CelticPagan for now)*

**Christianity traits**: render unto caesar (legitimacy +0.05), organised religion (Church ×1.25)

**RomanPagan traits**: state religion (legitimacy +0.05), elite religion (happiness ×0.95)

**CelticChristianity traits**: pagan syncreticism (happiness ×1.03), render unto caesar (legitimacy +0.025)

**NorsePagan traits**: valhalla (strategy ×1.1)

### `CULTURE_RELIGION_COMPATIBILITY`
Maps culture key → `{ allowed: Religion[], default: Religion }`:
- Celtic → allowed: [CelticPagan, CelticChristianity, Christianity], default: CelticPagan
- Roman → allowed: [RomanPagan, Christianity], default: RomanPagan
- Byzantine → allowed: [Christianity, RomanPagan], default: Christianity
- Germanic → allowed: [GermanPagan, Christianity], default: GermanPagan
- Viking → allowed: [NorsePagan, Christianity], default: NorsePagan

### `getAllowedReligions(culture)` / `getDefaultReligion(culture)` / `copyReligion(character)`
- `getAllowedReligions(culture)`: returns array of allowed `Religion` classes for a culture instance (uses `instanceof` check against `Cultures`)
- `getDefaultReligion(culture)`: returns a new instance of the default religion for a culture
- `copyReligion(character)`: creates a fresh instance of the character's current religion class (fallback: `CelticPagan`)

### `CULTURE_NAMES` / `getRandomCharacterName(culture)` / `getRandomSettlementName(culture)`
`CULTURE_NAMES` maps culture key → `{ characterNames: string[], settlementNames: string[] }` with ~15 character names and ~8 settlement names per culture (Celtic, Roman, Byzantine, Germanic, Viking).

- `getRandomCharacterName(culture)`: picks a random name from the culture's character name list
- `getRandomSettlementName(culture)`: picks a random name from the culture's settlement name list
- Both fall back to `"Unnamed"` / `"Settlement"` if culture is not found

### `Trait`
- `effects`: array of `Bonus` objects
- `activate(character)`: calls `character.activateBonus(bonus)` for each effect
- `deactivate(character)`: calls `character.deactivateBonus(bonus)` for each effect
- `getText()`: returns array of strings for tooltip display

### `Faction`
- `numPrivilegesAllowed = 4` (total across all privilege types)
- 3 privilege types: noble (4 levels), citizen (1 level), clergy (1 level)
- `changePrivilegeTentatively(index, change)`: pauses game clock via `forceStopTimer`
- `confirmPrivilegeChanges()`: applies `TemporaryLegitimacyBonus(-0.05, 5 years)`, unpauses
- `updatePrivileges()`: calls `member.updateFactionTraits()` for all members

### `checkTraitsComplete()`
- Called after every `addTrait` and `removeTrait` on the player character
- Checks whether all 5 `traitGroups` slots are non-null/undefined
- If all filled: calls `gameClock.unforceStopTimer(reason)` (only if the stop is currently held)
- If not all filled: calls `gameClock.forceStopTimer(reason)` (only if not already held)
- No-op for NPC characters (`isPlayer=false`) or characters without a `gameClock`

### `Faction` — Treasury
Each faction has its own gold, the player's just happens to be shown in the HUD.
- `settlements`: getter, all settlements of all members. `settlementsChanged()` has to be called when that list changes; `Character.addSettlement()`/`removeSettlement()` do
- `treasury`: `Cumulator` with two `SumAggModifier`s, `totalMarketIncome` and `totalAutoSellIncome`, which sum the `market` of each settlement. It has `timerPriority: -1`, so that it banks the income after the settlements have updated
- `bankrupt`: Variable, 1 while the treasury is negative, back to 0 once it is above 0. Each settlement has its own `bankrupt` Variable that follows the one of its leader's faction, and stops market purchases
- NPC factions start with 0 gold. After a rebellion the settlement belongs to a new faction, which takes half of the gold of the old one (but none of its debt)
- `addToTreasury(amount, reason)` (also on `Settlement`, for the faction it belongs to): adds `amount` directly to `treasury.baseValue`. For **one-off income or costs** only, e.g. nomad robbery gold, or bandit tribute (negative `amount`, which can leave the treasury negative, i.e. bankrupt). **Do NOT use this for recurring per-tick income** — that must be a Variable modifier on `treasury` so it appears in the tooltip breakdown.

Tested in `faction.test.js`.

### `Faction` — Research System
- `researchTree`: one `createResearchTree()` call per faction; this is the canonical tree the player interacts with
- `getTotalResearch()`: sums `resourceStorage.amount.baseValue` for `Resources.research` across all member settlements
- `canResearch(research)`: checks `research.researched`, sequential unlock (previous item in category must be researched), and `getTotalResearch() >= researchCost`
- `activateResearch(research)`: drains cost proportionally from each settlement's research storage via `oneOffDemand`; marks faction item `researched = true`; applies bonuses to all member settlements by finding matching item in each settlement's internal `research` tree by name and calling `settlement.activateBonus()` on each bonus

### `FactionResearchComponent`
- `UIBase` component subscribing to `props.internalTimer` (re-renders each tick)
- Renders pooled research total (`Math.floor(getTotalResearch())`) and all research categories
- Sequential unlock: item visible if `researched || j === 0 || researchList[j-1].researched`
- Uses `playerActions.research`
- Rendered in `GameUI` when "Research" button is active

### `CharacterComponent` / `FactionComponent`
- `CharacterComponent` subscribes to `character.legitimacy`
- Shows culture, religion, cultural traits, religious traits, trait groups (editable for player), skills, attributes, faction
- `ChoiceComponent` renders a tooltip-wrapped display or a MUI `Select` dropdown for editing
- **Styled sections**: `childRender()` uses horizontal dividers and uppercase section labels (matching village stats style). Sections: Identity, Cultural Traits, Religious Traits, Personal Traits, Skills, Attributes, Faction. Cultural and religious traits shown as pill badges in a flex row. Name shown with "Name:" label prefix.
- Religion dropdown uses `key={`religion_${character.culture?.name}`}` to force remount when culture changes, ensuring the allowed religion list updates correctly.
- Changes go through `playerActions.js`. Only your own character and faction can be changed
- Names change while you type. An empty name is refused, so then the last letter stays. Names that you chose no longer follow the culture (`_nameIsDefault = false`)

### Known Issues
- `addTrait()` throws if a trait group already has a trait — but `updateFactionTraits()` calls `removeTrait` then `addTrait` which should be safe; however if `factionTraits` is undefined on first call, `forEach` on undefined throws
- `copyCulture(character)` / `copyReligion(character)` create new instances by finding the matching class — works but creates a fresh instance losing any runtime state

---

## `events.js` — Event System

### Debug Flags
```js
const forceLastCheckedDebug = false;  // If true: forces all events to fire on day 2
const forceFireEvents = false;         // If true: forces all events to fire regardless of eventShouldFire_()
```
Both flags are now correctly set to `false`. Set them to `true` temporarily when debugging event logic.

### `Event` (base class)
- `checkEvery`: ticks between checks
- `lastChecked`: initialized to `-checkEvery` (or `-1` if forceLastCheckedDebug)
- `bannedUntil`: timestamp before which event cannot fire
- `eventDuration`: Variable for how long the event lasts
- `forcePause`: if true, pauses game clock on fire (player must make a choice)
- `pause`: if true, stops (but doesn't force-stop) timer on fire
- `excludeFromEventBan`: boolean, **default `false`** (set in base class constructor). Set to `true` on events that should always fire regardless of any active event ban (e.g. `HarvestEvent`). Every event has this field defined — never leave it undefined on a subclass.

`triggerChecks()` logic:
1. Call `endIfShouldEnd()` — ends event if `daysLeft() <= 0`
2. If not active AND enough ticks have passed AND not banned → fire

`isActive()`: `lastTriggered !== null && (lastEnded === null || lastTriggered >= lastEnded)`

### `SettlementEvent`
- `fire()`: calls `getBonuses()`, deactivates old bonuses, activates new ones on all settlements
- `end()`: deactivates all bonuses and event effects
- `applyChoice(eventChoice)`: activates choice effects, unpauses if `forcePause`
- `activateEventEffect()`: dispatches to `EventEffect.activate(event)` or `settlement.activateBonus(bonus)`

### `RegularSettlementEvent`
Adds variance to `checkEvery` on each check: `checkEvery = checkEveryAvg * randomRange(1-variance, 1+variance)`

### Concrete Events (all active as of MVP)
- `CropBlight`, `LocalMiracle`, `MineShaftCollapse`, `Fire`, `Pestilence` (Variable-based severity system — see below), `WolfAttack`, `CourtIntrigue` — original events, now all uncommented
- `WarmSpell` — happiness boost + coal demand reduction (fire_/end_ override). Coal reduction is ×0.7 multiplication (not flat addition). `getText()` override adds `'Coal demand reduced by 30% (×0.7) for the duration.'` since the coal modifier is applied directly (not via a `SettlementBonus`).
- `MerchantBoom` — tradeFactor boost via `SimpleSettlementModifier`
- `HuntingGameSurplus` / `DryHuntingLands` — HuntingCabin productivity modifier
- `Blizzard` — farm + general productivity penalty, coal demand increase, trade penalty (fire_/end_ override); only fires in winter
- `RatsInStorage` — immediate food loss via `oneOffDemand` (fire_ override)
- `NomadsArrive` — forcePause; choices: take in / send away / rob (if armyStrength sufficient)
- `BanditRaid` — forcePause; choices: pay tribute / fight (multi-stage battle) / do nothing; banned for first 2 years

### Battle System (§4.4+4.5)

#### `BattleArmy`
Holds `bowStrength`, `meleeStrength`, `totalStrength`, `strategySkill` Variables + `bowCount`/`meleeCount` plain numbers.

**Casualty fraction design** (important — do not revert):
- `bowStrength` and `meleeStrength` are built with one `addition` VariableModifier per unit type (added during `buildPlayerArmy`/`buildBanditArmy`).
- Each also has a `bowCasualtyFraction` / `meleeCasualtyFraction` Variable (starts at 1.0) applied as a `multiplication` modifier.
- Because `addition` has priority 1 and `multiplication` has priority 3, the unit additions are summed first, then the fraction scales the total.
- This means the tooltip shows the full unit breakdown AND the surviving fraction — exactly like every other Variable in the game.
- **Do NOT call `setModifiers([])` or `setNewBaseValue` on `bowStrength`/`meleeStrength` directly** — that would wipe the unit breakdown from the tooltip.

**`finalise()`**: records `startingBowCount` and `startingMeleeCount` only. No modifier changes needed.

**`applyBowCasualties(dead)`**: updates `bowCasualtyFraction` to `newCount / startingBowCount` with explanation showing survivors/total.

**`applyMeleeCasualties(dead)`**: updates `meleeCasualtyFraction` to `newCount / startingMeleeCount` with explanation showing survivors/total.

**`strategySkill`**: for player army, set to `settlement.leader.strategy` directly (the same Variable shown on the character page, so the tooltip shows the full trait/culture breakdown). For enemy army, a plain Variable.

#### Build functions
- `buildPlayerArmy(settlement)` — unit resource storages + mobilised civilians (only if `army.meleeCount > 0` after weapons — unarmed civilians are excluded); sets `army.strategySkill = settlement.leader.strategy`
- `buildBanditArmy(settlement)` — scaled to player unit count / population; creates plain `strategySkill` Variable

#### Round resolution
- `resolveSkirmishRound(state)` — strategy check → ground advantage → bow casualties using **cost-per-casualty model** (`bowCostPerCasualty = 3.0`): `dead = effectiveBowStrength / costPerCasualty`. Stronger side always kills more in absolute terms. Pushes `{text, vars}` log entry with per-round Variables for effective bow strengths and casualty counts. Accumulates `state.totalPlayerBowDead`.
- `resolveMeleeRound(state, firstRoundPenalty)` — bow support + melee → casualties using **cost-per-casualty model** (`meleeCostPerCasualty = 4.0`): `dead = totalAttack / costPerCasualty`. Pushes `{text, vars}` log entry with per-round Variables for attack values and casualty counts. Accumulates `state.totalPlayerMeleeDead`.

#### Casualty tracking
`_battleState` tracks `totalPlayerBowDead` and `totalPlayerMeleeDead` (integer counts accumulated across all rounds). On battle end (win, loss, or flee), `_endBattle` computes:
- `totalCasualties = totalPlayerBowDead + totalPlayerMeleeDead`
- `totalDead = Math.round(totalCasualties * battleCasualtyDeathRate)` — permanent deaths
- `totalInjured = totalCasualties - totalDead` — recover after battle

These are stored on `state` and displayed in `BattleUI.renderChoices()` when `state.ended`. `Settlement.killSoldiers()` removes the dead from both the army and the population, the injured just stay in the army. The dead are divided over archers and melee soldiers like the casualties were, and within those the type of unit is random. Their weapons are lost.

`battleCasualtyDeathRate` is a `BanditRaid` instance property (default 0.4). Set via `props.battleCasualtyDeathRate` passed from `Settlement` constructor (which gets it from `Game` constructor, which reads it from `scenario.battleCasualtyDeathRate`). Controlled by the "Battle casualty death rate" difficulty slider in `ScenarioSelectUI`.

#### Log format
`state.log` entries are `{ text: string, vars: { [key]: Variable } }`. The `text` contains `{key}` tokens that `BattleUI.renderLogEntry(entry)` replaces with inline `VariableComponent`s. This lets the player hover any number in the log for a full breakdown.

#### `BattleUI`
- Draggable via title bar (`data-drag-handle`), resizable via CSS `resize: both` on the `Box`.
- `renderLogEntry(entry)` splits `{key}` tokens and renders inline `VariableComponent`s.
- All numeric values use `VariableComponent` with `description` prop — **no `CustomTooltip` wrappers**.
- End-of-battle: when `state.ended`, shows casualty summary panel (killed / injured / total) and "Close battle report" button. Clicking it calls `event.closeBattleReport()`, which unforces the timer stop and sets `event._battleState = null`.
- `EventComponent` shows `BattleUI` whenever `event._battleState` is non-null (including after `ended`). Once `_battleState` is null, falls through to normal event modal.

#### `BanditRaid.advanceBattle(choice)`
Drives battle phase transitions. Enemy flees when `enemyTotal <= startingEnemyStrength * 0.25` (25% threshold). On battle end (also when fleeing), `_endBattle(playerWon, playerFled)` deals with the casualties and the raid and sets `state.ended = true` — timer is NOT unforced until player clicks "Close battle report".

#### `BanditRaid._applyRaid(settlement, playerFled)`
Used when the player does nothing, loses or flees. Takes all physical goods (resources with a `storageMultiplier`), including weapons, but not research, labour time or armed soldiers. Damages 1-3 flammable buildings and kills some civilians.

#### `applyBattleAftermath`
Happiness/legitimacy/health bonuses/penalties applied on battle end. Does not remove anyone from the population, that has already happened. The penalties for losing scale with `civilianDeaths / population` (the soldiers who died are not counted).

#### `EventComponent` (updated)
- Modal is now **draggable** (mouse events on `data-drag-handle` title bar) and **resizable** (`resize: both` CSS).
- Position stored in `this._modalPos = { x, y }` (pixel offset from center). Reset to `null` on re-open.
- Shows `BattleUI` whenever `event._battleState` is non-null (active battle OR end-of-battle report).

### Concrete Events

| Event | checkEveryAvg | Variance | Duration | forcePause | Fire chance |
|-------|--------------|----------|----------|------------|-------------|
| `CropBlight` | 1 year | 45% | 6 days | yes | 20% |
| `LocalMiracle` | 4 years | 25% | 18 days | no | 25% |
| `MineShaftCollapse` | 2 years | 50% | 1 day | yes | 20% (if mine exists) |
| `Fire` | 3 years | 45% | 1 day | no (pause) | 25% |
| `Pestilence` | 4 years | 35% | 5–7 days (severity 1–3) | yes | 25% |
| `WolfAttack` | 3 years | 35% | 1 day | yes | 25% |
| `CourtIntrigue` | 3.5 years | 35% | 1 day | yes | 35% |
| `HarvestEvent` | 1 year | 0 | permanent | no | always |

**Note**: All settlement events are active. `NomadsArrive` freezes `nomadGroupSize` at fire time (in `fire_()` override) to prevent re-rolling on every render. Group size is capped at 10% of current population (minimum 3).

### `Pestilence` — Variable-based severity system

`getBonuses()` rolls severity (1–3) and a success roll, then builds a chain of named Variables so the full damage calculation is transparent in the UI:

| Variable | Formula | Values |
|---|---|---|
| `severityScale` | `[0.6, 1.0, 1.6][severity-1]` | 0.6 / 1.0 / 1.6 |
| `severityFloor` | `0.18 × severity` | 0.18 / 0.36 / 0.54 |
| `rawHealthDamage` | `3 × 0.07 × (2 − 0.7 × successNumber) × severityScale` | varies |
| `healthDamage` | `clamp(rawHealthDamage, severityFloor, 1.0)` | [floor, 1.0] |
| `healthModifier` | `1 − healthDamage` | [0.0, 1−floor] |

`healthModifier` is passed as a `Variable` to `HealthBonus({amount: this.healthModifier})`. `SimpleSettlementModifier.apply()` already handles `amount instanceof Variable` — it creates a `VariableModifier({variable: this.amount, ...})` so the tooltip shows the full breakdown.

Duration: `[0.417, 0.5, 0.583][severity-1] × 12` → **[5, 6, 7] ticks** (was [6, 8, 10]).

`bonusFlavourText` includes severity name, health modifier percentage, and duration.

`successNumber` comes from `successToNumber(rollSuccess(0.5), majorModifier=2)` → {−3, −1, 1, 3}.

### `HarvestEvent`
- Fires every year (not a `RegularSettlementEvent`)
- Covers all settlements with the same bonus objects, so every settlement has the same weather
- `harvestSuccess = rollSuccess(0.7)` — 70% base success chance
- `harvestModifier = 0.95 + 0.05 * successToNumber(result, 3)` — 1.15 / 1.0 / 0.9 / 0.75 for major success / success / failure / major failure
- Applies `SpecificBuildingProductivityBonus` to Farm and `ChangePriceBonus` to food (inverse of harvest modifier)
- `forceGoodNextHarvest` flag: if true, the next `getBonuses()` call forces `harvestSuccess = successText` and `harvestModifier = 1.0` (decent, not amazing). Flag is cleared after one use. Set via `props.forceGoodNextHarvest` at construction time (used by `goodFirstYearHarvest` scenario field).
- **Harvest pop-up**: accepts `addGameMessage` callback prop (passed from `game.js` as `this.addGameMessage.bind(this)`). After rolling in `getBonuses()`, calls it with a formatted message: `🌾 Harvest: <Quality> (farm productivity <±N%>)`. Quality labels: Excellent / Good / Poor / Very Poor.
- `excludeFromEventBan = true` flag: overrides the base-class default of `false`. Documents that `HarvestEvent` is a **global event** (stored in `game.globalEvents`, not `settlement.settlementEvents`). The `eventBanUntilDay` scenario field only iterates `settlement.settlementEvents`, so the harvest is already excluded from the event ban by architecture. The flag is a safety marker in case the ban logic is ever refactored. All other events inherit `excludeFromEventBan = false` from the `Event` base class constructor.

### `EventEffect` subclasses
- `ChangeEventDuration`: multiplies `eventDuration` by `amount`
- `TemporaryEventDisabled`: calls `setEventBan(amount)` — prevents re-firing for `amount` days

### `EventChoice` / `ProbabilisticEventChoice`
- `ProbabilisticEventChoice.getEffects()`: rolls `rollSuccess(successChance.currentValue)` the first time, remembers the result in `lastRoll`, and returns appropriate effects
- `successChance` is a Variable (can be modified by character skills)
- `getText()` shows probabilities before choice is made, roll result after

### `EventComponent`
- Subscribes to `event.timer`
- Shows event name in red until read, black after
- Opens a Modal with event text, choice buttons, and applied choice display
- **Auto-opens modal on fire**: tracks `_lastAutoOpenedTrigger` (the `lastTriggered` timestamp). In `childRender()`, if `event.isActive() && !event.read && lastTriggered !== _lastAutoOpenedTrigger && !modalOpen`, calls `setTimeout(() => setModalOpen(true), 0)` to auto-open. The `setTimeout` avoids setState-during-render. Only fires for events rendered in the settlement header (player settlements only, since NPC settlements have no `settlementEvents`).

### Known Issues
- `TemporaryEventDisabled.deactivate()` is a no-op — the ban is set but never cleared on deactivate

### Developer Notes on Events

> These are intentions from `handwritten_notes.md`. Do not implement without confirmation.

- **Gradual event effect fade-out** *(deferred — document only)*: Rather than cutting event bonuses off abruptly when an event ends, effects should decay smoothly. The desired curve is heavily skewed toward the original value — the effect should barely change for most of the duration, then drop off sharply near the end before being cut. Suggested approach: use a `TemporaryModifierBonus` subclass that applies a time-based multiplier to the bonus amount each tick, using a curve like `f(t) = (1 - t^k)` where `t` is proportion of duration elapsed and `k` is a large exponent (e.g. 4–6) so the value stays near 1 for most of the event and only falls meaningfully in the last ~20% of duration. The existing `TemporaryModifierBonus` class in `bonus.js` would need a `fadeOut: true` prop and access to the event's remaining duration. **Do not implement without confirmation.**

- **Wolf attack**: should depend on how much weaponry the settlement has available (currently fires regardless of military strength)
- **Fire event**: add a probabilistic outcome where high administration allows better building organisation. Also add an `EventEffect` that permanently increases `checkEvery` (fire prevention improves after a fire).
- **Default `_eventShouldFire()` with probability prop**: add a probability prop to the base `RegularSettlementEvent` class so simple events don't need to override `eventShouldFire_()`. Also add an `EventEffect` that changes the firing probability.
- **Pestilence health penalty**: the developer notes that the health penalty should NOT be temporary. Currently it is implemented as a `TemporaryHealthBonus` — this may be a design change or a bug. **Ask before changing.**
- **Planned new events** (rough ideas, do not implement without confirmation):
  - Blizzard: increased coal demand, massively increased trade costs
  - Rats in storage: lose food
  - Landslide: spend money or face unhappiness
  - Warm spell: happiness boost, less coal demand
  - Merchant boom: trade factor increase
  - Hunting game surplus: HuntingCabin productivity increase
  - Dry hunting lands: HuntingCabin significant decrease
  - Large group of nomads arrives: choices — take in, trade with, send away; risk of robbery follow-up event
  - Bandit raid: fight, pay off, or get raided

---

## `logger.js` — Debug Inspector

### `Logger` (singleton)

**Log level constants** (exported):
```js
LOG_LEVELS = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3, GAME_MSG: 4 }
```
`GAME_MSG` (4) is the highest level — used exclusively by `addGameMessage()` for player-facing messages. Setting `inGameLogLevel = GAME_MSG` shows only those messages in the panel.

**Two log stores:**
- `fileLog`: array of all entries ever logged — never trimmed. Shape: `{ ts, level, levelName, message, context }`. Used for download.
- `inGameLog`: filtered subset of `fileLog` where `entry.level >= inGameLogLevel`. Default `inGameLogLevel` is `INFO` (1).

**Core API:**
- `Logger.getLogger()` / `Logger.constructLogger()` — lazy singleton
- `Logger.debug(message, context)` / `Logger.info(...)` / `Logger.warn(...)` / `Logger.error(...)` — static convenience methods
- `log(level, message, context)` — core method; pushes to `fileLog`, conditionally to `inGameLog`, notifies subscribers
- `setInGameLogLevel(level)` — changes the filter level and rebuilds `inGameLog` from `fileLog`
- `getFileLogBlobUrl()` — returns a blob URL for the full `fileLog` as a `.txt` file (used as fallback)

**Legacy API (preserved):**
- `addLine(line)`: appends to `lines` array (legacy in-game log), notifies subscribers
- `setInspect(inspect)`: sets the current inspected object, pushes to history (max 35)
- `backOne()`: pops history and re-inspects previous object
- `subscribe(callback)` / `unsubscribe(callback)`: standard pub/sub

**Log calls in codebase (42 total):**
- `game.js`: game construction, treasury bankruptcy/recovery, NPC research, scenario application, day-2 cleanup, treasury additions, global event firing, rebellion, game over
- `events.js`: event fire/end/choice applied, harvest result, crop blight, pestilence severity, nomads choices, bandit tribute, battle win/loss
- `settlement.js`: rebellion, auto-sell excess goods, arm/disarm soldiers
- `character.js`: privilege confirmation, research activation, trait add/remove
- `save_load.js`: save success/failure, load success/failure

### `LoggerComponent`
- Log level selector buttons (DEBUG / INFO / WARN / ERROR) — calls `setInGameLogLevel`
- File log download link — calls `getFileLogBlobUrl()`
- Renders the current `inspect` object
- If `inspect instanceof Variable`: renders `VariableComponent` in expanded mode
- Otherwise: renders `renderObject()` which shows all properties
  - `Variable` values: rendered as `VariableComponent`
  - Functions: rendered as source code string
  - Objects: rendered as clickable `{object}` that calls `setInspect`
- "Go Back" button calls `logger.backOne()`

### Known Issues
- `backOne()` pops twice from `inspects` (once explicitly, once via `setInspect`) — the history navigation is off by one

---

## `save_load.js` — Serialization

> **Known not to work, and not needed yet (developer, 2026-12-17).** Do not fix unless asked. See "Save/Load System" in the top-level `knowledge.md` for why loading fails. This section describes the intended design.

### `CLASS_MAP`
Maps class name strings to `{ constructor, hasInit }`. `hasInit: true` means `instance.init()` is called after deserialization.

Classes with `hasInit: true`: Game, Settlement, Timer, Variable, Cumulator, SumAggModifier, CourtIntrigue, CropBlight, Fire, HarvestEvent, LocalMiracle, MineShaftCollapse, Pestilence, WolfAttack.

Classes with `hasInit: false` (added for cultures/religions): Byzantine, Germanic, Viking, CelticPagan, GermanPagan, Christianity, RomanPagan, CelticChristianity, NorsePagan.

### `EXCLUDED_PROPS`
`component`, `react`, `_reactInternals`, `logHref` — never serialized.

### `SPECIAL_PROPS`
`subscriptions`, `subscribed`, `callback`, `modifierCallbacks`, `_subscriptionSources`, `_initializing`, `currentDepth` — excluded from serialization; re-established by `init()`.

### `serializeObject(obj, seen)`
- `seen`: `WeakMap<object, id>` for circular reference tracking
- Circular refs serialized as `{ $ref: id }`
- Arrays serialized recursively
- `Date`, `Set`, `Map` have special `$type` handling
- `Variable` instances have a dedicated serialization path preserving `baseValue`, `currentValue`, `modifiers`, `min`, `max`, `explanations`, `visualAlerts`
- All other objects: `{ $type: constructor.name, $id: id, $data: {...props} }`

### `deserializeObject(serialized, seen)`
- `seen`: `Map<id, instance>` for circular reference resolution
- Resolves `$ref` by looking up in `seen`
- For `Variable`: creates instance via `Object.create(Variable.prototype)`, populates props, calls `init()`
- For other classes: looks up in `CLASS_MAP`, creates via `Object.create`, populates props, calls `init()` if `hasInit`
- Unknown types: returns `$data` as plain object with a console warning

### Known Issues
- `VariableModifier` is in `CLASS_MAP` but `AggregatorModifier`, `ListAggModifier`, `SumAggModifier` (only `SumAggModifier` is present) are not fully covered
- `visualAlerts` is a function reference — serialized as `undefined` (functions are skipped by `JSON.stringify`); after load, visual alerts will be missing
- The `subscriptionPriorities` saved for Variables are restored as `_savedSubscriptionPriorities` but `init()` creates empty subscriptions for them rather than the actual callbacks — this is a placeholder that doesn't fully restore subscription behaviour

---

## `UIBase.js` — Base Component

All class-based UI components extend `UIBase`.

### Two Subscription Modes

**Static (original)**: call `this.addVariables([variable1, variable2])` in the constructor. Subscriptions are set up once on mount and never change. Use when the variables you care about never change identity across re-renders.

**Dynamic (new)**: call `this.addVariableGetters([getter1, getter2, ...])` in the constructor, where each getter is `{ key: string, get: (props) => Variable }`. On mount AND on every `componentDidUpdate`, the getters are re-evaluated against the current props. If any variable identity has changed, old subscriptions are torn down and new ones are set up. Use when props (e.g. `props.character`) can change after mount.

The two modes can be combined.

### Static API: `addVariables(variables)`
- Can only be called once (throws if called twice)
- Stores `{key, variable}` pairs in `this.subs`
- On mount: subscribes each variable; on change, calls `setState` with the variable as the new state value for that key

### Dynamic API: `addVariableGetters(getters)`
- Accepts `[{ key: string, get: (props) => Variable }, ...]`
- On mount: evaluates all getters, subscribes to each variable, sets state
- On `componentDidUpdate`: re-evaluates getters; if any variable identity changed, tears down old subscriptions and sets up new ones
- On unmount: tears down all dynamic subscriptions

### Pattern (static)
```js
constructor(props) {
    super(props);
    this.addVariables([variable1, variable2]);  // call once in constructor
}
```

### Pattern (dynamic — for prop-dependent variables)
```js
constructor(props) {
    super(props);
    this.addVariableGetters([
        { key: 'legitimacy', get: (p) => p.character.legitimacy }
    ]);
}
```

### Known Issues
- `addVariables` uses array index as the state key — so `this.state[0]`, `this.state[1]`, etc. This means state keys are numbers, not meaningful names
- `variablesSet` flag prevents calling `addVariables` twice, but subclasses that call `super(props)` and then `addVariables` in the same constructor are fine; the issue arises if a subclass tries to add more variables later

---

## `UIUtils.js` — Barrel Re-export

Re-exports everything from the variable system for convenient import in settlement/game code:
- From `modifier.js`: all type constants + `UnaryModifier`, `VariableModifier`
- From `variable.js`: `Variable`, `VariableComponent`, `makeTextFile`
- From `aggregator.js`: `AggregatorModifier`
- From `cumulator.js`: `Cumulator`, `CumulatorComponent`
- From `listAggModifier.js`: `ListAggModifier`
- From `trendingVariable.js`: `TrendingVariable`, `TrendingVariableComponent`

---

## `utils.js` — Utilities

### `titleCase(str)`
Uppercases first character only. Does not handle multi-word strings.

### `roundNumber(number, dp=3)`
`parseFloat(number.toFixed(dp))`. If `number` is `undefined`, `null`, or `NaN`, logs a warning and returns `0` instead of throwing.

### `percentagize(amount)`
`roundNumber((amount - 1) * 100, 1)` — converts a multiplier (e.g. 1.05) to a percentage string ("5").

### `randomRange(low, high)`
`low + (high - low) * Math.random()`

### `TooltipDepthContext`
`React.createContext(0)` — exported from `utils.js`. Tracks how many tooltip layers deep the current render is. `HTMLTooltip` reads this and wraps its `title` content in `<TooltipDepthContext.Provider value={depth+1}>` so nested tooltips know their depth automatically.

### `HTMLTooltip`
Depth-aware MUI `Tooltip` function component (converted from `styled` component). Reads `TooltipDepthContext`:

**Placement strategy (all depths)**: Placement is chosen manually on `mouseenter` (before MUI opens the tooltip) by measuring the anchor element's position. If the anchor's right edge is past **2/3 of `window.innerWidth`** (i.e. in the rightmost third of the screen), the tooltip opens to `"left-start"`; otherwise it opens to `"right-start"` (nested) or `"bottom-start"` (top-level). **All MUI repositioning modifiers are disabled** (flip off, preventOverflow off, adaptive off) — we handle placement ourselves to avoid the recalculate loop that `flip` causes near viewport edges.

- **Depth 0 (top-level)**: Default `"bottom-start"`, switches to `"left-start"` when anchor is in the rightmost third. Renders via portal (no `disablePortal`) for correct z-index above all containers.
- **Depth ≥ 1 (nested)**: Default `"right-start"`, switches to `"left-start"` when anchor is in the rightmost third. `disablePortal: true` keeps it inline (no flash-to-origin).

**Implementation**: Placement is computed in `onMouseEnter` (fires before MUI opens the tooltip) using `e.currentTarget.getBoundingClientRect()`. The result is stored in `openLeftRef` (a `useRef`, not state) — **no `setState` or `forceRender`**. MUI's own render cycle picks up the correct placement from the ref when it opens the tooltip. A second ref `isOpenRef` tracks whether the tooltip is currently visible; placement is only updated while the tooltip is **closed** (hysteresis) — this prevents side-to-side jitter when the anchor is near the threshold (opening on the left shifts layout, which could move the anchor across the threshold and flip placement back). `onOpen` sets `isOpenRef.current = true`; `onClose` sets it back to `false`. Children are cloned via `React.cloneElement(React.Children.only(propChildren), { onMouseEnter })` to inject the handler without adding any DOM element. **Do NOT use `display: contents` span wrappers** — a span with `display: contents` has no layout box, so `getBoundingClientRect()` returns all zeros and Popper.js positions the tooltip at (0,0) = top-left of window.

**Pin feature**: A 📌 button in the top-right corner of every tooltip lets the player pin it open. When pinned, `open={true}` + all MUI listeners disabled (`disableHoverListener`, `disableFocusListener`, `disableTouchListener`) keep the tooltip visible after mousing away. A `useEffect` adds a `document mousedown` listener (capture phase) that unpins when clicking outside the tooltip content (`tooltipContentRef`). The pin button uses `e.stopPropagation()` on `mousedown` and `click` to prevent the document listener from immediately unpinning. `pinned` is React state (triggers re-render to switch between controlled/uncontrolled open). The pin button is injected into the title wrapper div alongside the `TooltipDepthContext.Provider`.

**`pinOnClick` prop**: When `pinOnClick={true}` is passed to `HTMLTooltip`, clicking the child element automatically pins the tooltip. Implemented by injecting an `onClick` handler into the cloned child element alongside the existing `onMouseEnter`. `VariableComponent` passes `pinOnClick={true}` to its `HTMLTooltip` so clicking any variable value pins its tooltip open — useful for drilling into nested breakdowns without the tooltip closing.

**`mountKey` unpin fix**: When unpinning, MUI's internal open state stays `true` because we had `open={true}` with all hover listeners disabled — MUI never received a close signal, so the tooltip lingered until the next hover cycle. Fixed by adding a `mountKey` counter state. On unpin (`doUnpin()`), `mountKey` is incremented, which changes the `key` prop on `StyledTooltipBase`, forcing React to unmount and remount the MUI Tooltip with fresh (closed) internal state.

**`PinParentContext`**: New React context (exported from `utils.js`). Each `HTMLTooltip` reads `PinParentContext` to get its parent's `doPin` callback, and provides its own `doPin` to children via `PinParentContext.Provider` (wrapped around the title content alongside `TooltipDepthContext.Provider`). When a tooltip is pinned (via 📌 button, `pinOnClick`, or any other mechanism), it calls `doPin()` which: (1) sets `pinned=true` on itself, and (2) calls `pinParent()` to propagate the pin up to all ancestor tooltips. This ensures that pinning a deeply nested tooltip automatically pins the entire chain of parent tooltips, keeping them all visible.

The `title` content is always wrapped in `<TooltipDepthContext.Provider value={depth+1}>` so any `HTMLTooltip` rendered inside the title (e.g. a `VariableComponent`'s own tooltip) automatically knows it is nested and opens rightward.

Styles (applied at all depths via `StyledTooltipBase`): white `#ffffff` background, `#333` text, `13px` font, `line-height: 1.7`, `#c8c8d0` border, `border-radius: 4px`, `box-shadow: 0 2px 8px rgba(0,0,0,0.18)`, `padding: 8px 12px`, max-width 560px, **min-width 220px**.

### `CustomTooltip`
Wraps `HTMLTooltip`. Accepts `items` array where each item can be:
- `Variable` instance → renders `VariableComponent`
- `string` → renders in italic span
- `{text, style}` object → renders with custom style
- Throws on unknown type

---

## `config.js`

```js
const config = { buttonVariant: "outlined" };
```
Used in `hud.js` for Play/Pause/Next Day buttons.

---

## UI Components

### `theme.js` — Theme System
- Provides a live-switchable theme system for the game UI
- **Four themes**: `parchment` (soft aged paper), `parchmentDark` (darker parchment), `iron` (dark iron/charcoal), `ironSlate` (cooler slate variant)
- **`ThemeContext`**: React Context whose value is the current theme object; default value is the `parchment` theme
- **`THEME_LIST`**: exported array of all theme objects (used to render switcher buttons)
- **`getTheme(id)`**: returns a theme by its `id` string, falling back to `parchment`
- **`useTheme()`**: hook for functional components
- **Class component pattern**: add `static contextType = ThemeContext` (or `ComponentName.contextType = ThemeContext` after the class definition), then access `const c = this.context?.colors` in `childRender()` / `render()`
- **`App.js` integration**: owns theme state (persisted in `localStorage` key `'darkAgesTheme'`), wraps game in `<ThemeContext.Provider value={theme}>`, renders theme-switcher buttons in the bottom toolbar
- **Color tokens** (all accessed via `theme.colors.*`):
  - `pageBg`, `contentBg`, `contentBgAlt`, `contentBgHover` — layered backgrounds
  - `textPrimary`, `textMuted`, `textAccent` — text colours
  - `accent` — active/highlight colour (active HUD buttons, selected nav items)
  - `borderLight`, `borderMid`, `borderStrong` — border intensity levels
  - `hudBg`, `hudBorder` — HUD and bottom toolbar
  - `sidePanelBg`, `sidePanelBorder` — left navigation panel
  - `btnBorder`, `btnText`, `btnHoverBg` — button styling
  - `warningBg`, `warningBorder`, `warningText` — warning banner
  - `modalBg`, `modalBorder` — modal overlays

### `gameUI.js` — `GameUI`
- Uses `props.game` passed from `App.js` (no longer creates its own `Game` instance)
- 3-column MUI Grid: SidePanel (xs=2) | HUD+MainUI (xs=8) | Logger (xs=2)
- **Main content column** (`xs=8`) has `height: 100vh; overflow-y: auto` — its own scroll container so that `position: sticky` children work correctly within it. Has `paddingBottom` to reserve space for the fixed message log + bottom toolbar.
- **Sticky header block**: a single `position: sticky; top: 0; zIndex: 100` div (with `ref={this._stickyHeaderRef}`) contains the HUD, `WarningBanner`, and back/forward nav buttons — all three stick together at the top when scrolling. `_stickyHeaderRef.current.offsetHeight` is measured on each render and passed as `stickyHeaderHeight` prop to `MainUI` → `SettlementComponent`, so the settlement sticky header always clears the block exactly.
- **`MessageLogPanel` (updated)**: rendered outside the main grid as `position: fixed; bottom: 40px; left: 0; right: 0; zIndex: 190` — always visible just above the App.js bottom toolbar. Shown by default (`showMessageLog` defaults to `true`). Now receives a `logger` prop (the singleton `Logger`) instead of `messageLog`. Subscribes to the logger in `componentDidMount` and reads from `logger.inGameLog` — so the log level selector in `LoggerComponent` directly controls what appears here. Entry format: `{ ts, level, levelName, message, context }`. Day is shown from `entry.context?.day` when present. Entries are colour-coded by level (DEBUG=grey, INFO=default, WARN=dark yellow, ERROR=red).
- `setSelected(selected)`: pushes to `_navHistory`, truncates forward history, updates `this.state.selected`; also clears `showResearch` state
- Shows `GameMessage` modal when `game.gameMessages.length > 0`
- **Back/Forward navigation**: `_navHistory` array + `_navIndex` pointer. `navBack()` / `navForward()` move the index and call `setState`. Two MUI `Button` components (← →) rendered inside the sticky header block; disabled when at history boundaries or when Research or Tutorial panel is open. Initial history entry is `game.playerCharacter`.
- **Research panel**: "Research" button toggles `showResearch` state. When true, renders `FactionResearchComponent` (from `characterUI.js`) instead of `MainUI`.
- **Tutorial panel**: `showTutorial` state boolean. When true, renders `TutorialUI` (from `./TutorialUI`) instead of `MainUI` or Research. Opening tutorial closes Research; opening Research closes tutorial. Back/forward nav disabled while tutorial is open. `TutorialUI` is a pure React component (no Variable subscriptions) with interactive demos.

### `GameMessage`
- Subscribes to timer (so it re-renders)
- Calls `timer.stopTimer()` in `childRender()` — stops the game while message is shown
- "Close" button calls `readGameMessage()` which shifts the first message

### `MessageLogPanel` (updated)
- Pure React component (not UIBase)
- Props: `messageLog` (array of `{text, day}` objects), `show` (boolean), `onToggle` (callback)
- Toggle button shows/hides the panel; button label shows message count when hidden
- When shown: scrollable div (**max-height 120px** — ~4 rows before scrolling) showing all messages newest-first
- Each entry shows the day number and message text
- Rendered by `GameUI.childRender()` as a `position: fixed; bottom: 40px` element outside the main grid

### `hud.js` — `HUD`
- Subscribes to `treasury` and `gameClock`
- Uses `ThemeContext` (`HUD.contextType = ThemeContext`)
- Shows: `TimerComponent` (translated time text, 18px bold serif), harvest quality with tooltip (**18px bold**, opacity 0.9 — increased from 14px for visibility)
- Treasury: 🪙 prefix, 22px bold serif, `CumulatorComponent` showing current value and expected change
- **Play**, **Pause** and **Next Day** buttons: filled with the `accent` colour when they are allowed (see `playerActions.js`), else disabled. While the clock is force-stopped, the tooltip says why

### `mainUI.js` — `MainUI`
- Subscribes to `internalTimer` (re-renders on every internal tick)
- Renders `SettlementComponent` if selected is a `Settlement`
- Renders `CharacterComponent` if selected is a `Character`

### `TutorialUI.js` — Tutorial / How to Play Page

Pure React component (no Variable subscriptions). Accessed via 📖 How to Play in the side panel.

**Sections:**
1. **UI & Principles** — tooltips (with interactive nested tooltip demo), circular variable connections (diagram), trending variables (live animated demo with target buttons)
2. **Gameplay** — character creation, job assignment, buildings, research, trading, rationing
3. **Starter tips** — noble privileges, 0.6 rations, wooden huts, other early-game advice

**Interactive demos:**
- `TooltipDemo` — React class component; hover the outer value to see a breakdown tooltip, hover inner values to see their breakdowns (3 levels deep). Simulates the real in-game tooltip nesting behaviour.
- `TrendingDemo` — React class component with `setInterval` (800ms). Shows happiness and health drifting toward a target. Buttons let the player set the target to 0.20/0.45/0.65/0.85. Cleans up interval in `componentWillUnmount`.

**Helper components** (all pure functions): `SectionHeader`, `SubHeader`, `Para`, `Callout` (info/tip/warning variants), `BulletList`, `ConnectionDiagram`.

Uses `ThemeContext` (`TutorialUI.contextType = ThemeContext`). Falls back to hardcoded colours if context is unavailable.

---

### `sidePanelUI.js` — `SidePanel`
- Subscribes to `internalTimer`
- Uses `ThemeContext` (`SidePanel.contextType = ThemeContext`)
- Shows section labels: **Characters** (above player character), **Settlements** (above settlement list)
- All nav items are 16px; selected item highlighted with `accent` colour
- **Research** nav item (📜 Research) sits between Characters and Settlements; toggles `showResearch` state in `GameUI` via `onToggleResearch` prop; clicking a settlement/character also closes the Research panel
- **Tutorial** nav item (📖 How to Play) pinned at the bottom of the side panel via `marginTop: auto` on a flex container; toggles `showTutorial` state in `GameUI` via `onToggleTutorial` prop; opening tutorial closes Research and vice versa; clicking a settlement/character also closes the Tutorial panel
- Clicking calls `setSelected` to update `GameUI` state
- **Settlement name inline editing**: player-owned settlements show a ✏️ pencil icon next to the name. Clicking the icon opens an MUI `TextField` (inline, replacing the name text). Saving (on `onBlur` or Enter key) does `playerActions.renameSettlement`. Pressing Escape cancels without saving. NPC settlements show only the name (no edit icon).

---

## Unit Testing Ideas

### `timer.js`
- `startTimer()` begins incrementing `currentValue` at correct interval
- `stopTimer()` halts increments
- `forceStopTimer(reason)` prevents `startTimer()` from running
- `unforceStopTimer(reason)` re-enables timer only when all force-stops cleared
- `forceTick()` does nothing when force-stopped
- `timeTranslator` correctly maps tick 0→11 to day/season/year
- `killTimer()` clears subscriptions

### `rolling.js`
- `rollSuccess(0)` always returns failure or major failure
- `rollSuccess(1)` always returns success or major success
- `getProbabilities` probabilities sum to 1.0
- `successToNumber` returns correct values for all four outcomes
- `chooseRandomly` returns element from array

### `character.js`
- `Character` constructor creates correct Variables; accepts `religion` prop
- `addTrait` activates bonus on all settlements
- `removeTrait` deactivates bonus on all settlements
- `changeCulture` removes old cultural traits and adds new ones; resets religion if incompatible
- `changeReligion` removes old religious traits and adds new ones
- `getAllowedReligions(culture)` returns correct allowed religion classes for a culture instance
- `getDefaultReligion(culture)` returns a new instance of the default religion for a culture
- `getRandomCharacterName(culture)` / `getRandomSettlementName(culture)` return culture-appropriate names
- `Faction.changePrivilegeTentatively` pauses game clock
- `Faction.confirmPrivilegeChanges` applies legitimacy malus
- `Faction.getNumPrivileges` sums correctly

### `events.js`
- `Event.triggerChecks` fires after `checkEvery` ticks
- `Event.isActive` returns correct value
- `Event.daysLeft` returns correct remaining days
- `SettlementEvent.fire` applies bonuses to settlement
- `SettlementEvent.end` removes bonuses
- `SettlementEvent.applyChoice` activates choice effects and unpauses
- `ProbabilisticEventChoice.getEffects` returns correct effects per roll
- `HarvestEvent` fires every 12 ticks
- `setEventBan` prevents firing within ban period

### `save_load.js`
- Round-trip: `loadGame(saveGame(game))` preserves `baseValue` and `currentValue`
- Circular references serialize and deserialize correctly
- `hasInit: true` objects have `init()` called after deserialization
- Unknown class types fall back gracefully
- `Date`, `Set`, `Map` serialize and deserialize correctly
