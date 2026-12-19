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
| `diplomacy.js` | `TradeAgreement` class + `judgeTrade()` and `judgeForProposer()` (§5). Once a year the NPC judges the agreement again (`judge`), then both sides deliver; a few days before, `onShortfall` warns if you won't have enough; if either lacks its goods, nothing is exchanged and the agreement is cancelled. Goods that don't fit in a full storage are sold as overflow. After each exchange `onExchange` sends a message (in `playerActions.proposeTrade`: what was delivered and got, and the day of the next delivery, `getNextExchangeDay()`, which the trade screen and the command line show too). Tested in `diplomacy.test.js`. Kept separate from `game.js` to avoid circular imports. |
| `timer.js` | `Timer` extends `Variable`; drives all ticks via `setInterval` |
| `seasons.js` | Season constants; `daysInYear = 12`, 3 days a season; the next season; the coal need of each season |
| `rolling.js` | Probabilistic roll helpers |
| `character.js` | `Character`, `Culture`, `Trait`, `Faction` |
| `characterUI.js` | `CharacterComponent`, `FactionComponent`, `FactionResearchComponent`, `ChoiceComponent` |
| `playerActions.js` | Everything the player can do and when it is allowed, see "Player Actions" |
| `playerActions.test.js` | Every action, allowed and refused |
| `diplomacyUI.js` | `DiplomacyComponent` — trade agreements and proposals |
| `events/` | `Event`, all concrete events, battles, and their pop-ups |
| `DraggableModal.js` | Pop-up that can be dragged and resized, for events and battles |
| `logger.js` | Singleton `Logger` + `LoggerComponent` debug inspector |
| `save_load.js` | JSON serialization/deserialization with circular-ref tracking |
| `UIBase.js` | Base React class component with Variable subscription wiring |
| `UIUtils.js` | Re-export barrel for the variable system |
| `utils.js` | `titleCase`, `roundNumber`, `HTMLTooltip`, `CustomTooltip` |
| `config.js` | Global UI config (`buttonVariant: "outlined"`) |
| `theme.js` | Theme system: `ThemeContext`, four themes, colour tokens |
| `gameUI.js` | Top-level 3-column layout component |
| `hud.js` | HUD: timer, harvest quality, play/pause/next-day, treasury. The countdown under the treasury (`daysUntilBankrupt()`) counts the day on which it goes below 0 (1 is "Gold runs out tomorrow"; not "bankrupt", as purchases stop when the gold runs out, so only one-off costs can make you bankrupt), and is hidden beyond `COUNTDOWN_LIMIT` (3 years). Under it, the same countdown for food and coal of each player settlement (question 96, `getStockCountdowns()`): `daysUntilRunsOut(storage.amount)` is the first day on which the stock can't cover the day's use at today's rate (`baseValue` and `expectedChange` of the `amount` Cumulator, as the gold's), "Food runs out tomorrow" / "Coal runs out in ~N days", with the settlement's name if the player has more than one. Same colours and limit as the gold. The command line shows them too, as its top bar is the HUD |
| `mainUI.js` | Main panel: renders Settlement or Character view |
| `sidePanelUI.js` | Side panel: navigation list |
| `TutorialUI.js` | In-game tutorial / how-to-play page (📖 How to Play in side panel) |
| `game_logic.test.js` | Broader game logic tests: variables, rebellion, save/load round-trip |
| `scenario_debug.test.js` | Smoke test: constructs all scenarios, checks no ERROR logs |
| `character_culture.test.js` | Culture/religion trait activation, name lists, compatibility |
| `events/events.test.js`, `events/battle.test.js`, `events/eventsUI.test.js` | Every event and choice; whole battles with their logs; the pop-ups |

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
| `startOver` | `replaceGame` (gets the new game, see `Game.startAgain()`). Only before the first day has passed |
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
| `readEvent` | `event` (in the UI, opening its pop-up does this by itself; EventComponent still sets `event.read` directly) |

- After the game is over, and during a battle until its report is closed, only reading messages and the battle actions are allowed
- Unread messages don't block anything here, though in the UI they cover the screen
- A trait that you already have, or a preset of which you have all traits (a scenario can give them), is refused with "You already have ...", instead of doing nothing
- Traits, presets, culture and religion can only be chosen before the first day has passed (`afterDayOne`). On the character screen they are then locked, and the tooltip says why (`lockedReason` of `ChoiceComponent`)
- A preset (`LEADER_PRESETS`) only chooses the five traits, not the culture, so its description names no culture ("Military commander", not "Roman military commander")
- `buy` is refused while bankrupt, unless it only lowers what is sold. `sell` is always allowed. Both look at the base values that the player chose, not at the 0 of being bankrupt (`Market.getTradeVariable()`)
- `buy` while selling first sells less, and what is left of the amount crosses over into buying; `sell` the other way round (`Market.changeTrade()`, question 67). It doesn't cross over into buying while bankrupt, or into buying a good you can't make: there it stops at 0
- The market lists `getMarketGoods(settlement)`: goods you can make, have in store, chose to buy or sell, or that overflow (`hasOverflow()`) (questions 54 and 66). `buy` and `sell` refuse other goods ("You can't make X yet, and have none"). A good you can't make can only be sold ("You can't make X, so you can only sell it"): buying it is still an open design question (see "Market: Buying Inputs Without Producing Them" in the top knowledge.md)
- `proposeTrade` asks the NPC through `judgeTrade()` in `diplomacy.js` (plans/npc_trade_acceptance.md), with `proposer` (the player's settlement). Per good, each settlement has Variables made once (in a `WeakMap`, so they aren't subscribed to twice): the daily change of its stock, its value (the middle price, halfway between its market's sell and buy price, question 65; research has no market, so its prices are made the same way from the library's ideal price), and what it can give in a year (stock + 12 × the daily change). `worth` = amount offered × value × `offerFactor`, `cost` = amount asked × value × `requestFactor`. The factors are 1 ± `diplomacyEffect` = `DIPLOMACY_TRADE_SCALE` (0.1) × the diplomacy of the proposer's leader (question 64; the same scale as diplomacy's effect on popular support). Whether the NPC is running out of a good no longer matters.
- `getTradeWarning(game, offer)`: a warning (not a refusal) when what you give is worth at least `TRADE_WARNING_RATIO` (1.5) times what you get, both at the middle prices of your own market (`judgeForProposer()`, which fills `worth` and `cost` of the player's own settlement). The trade window shows it with "Worth to you" and "Cost to you"; the CLI's `trade` adds it after "Done." (question 65)
- Each agreement made by `proposeTrade` is judged again before each delivery, with the same `npcRefuses()` (`judge` of `TradeAgreement`), and cancelled with a message if the NPC no longer wants it. `TradeAgreement.WARNING_DAYS` (3) days before a delivery that you won't be able to make (stock at the end of today + the daily change for each day left), a message warns, once per delivery (`onShortfall`) (question 42). The trade window shows them, and judges the offer when it changes, not while rendering. A good can't be traded for itself. Neither can labour time: `Resource.canBeTransported` is false for it, and `getTradeGoods()` leaves it out
- Everything here that depends on the `events/` folder is in one section. The choices of an event are found by name, because `getEventChoices()` can make new ones every time
- `chooseForEvent` is refused with the choice's own reason (`EventChoice.refuse`/`whyNot()`): paying a tribute without the gold in the treasury (question 58), fighting without soldiers ("You have no soldiers", question 59). The pop-up disables that button and adds the reason to its tooltip; the CLI adds "Not possible now: ..." under the choice

---

## `game.js` — Game Class

### Key Properties
- `this._scenario` — the scenario config object passed to the constructor (or `null`)
- `this.npcCharacter` — the first leader of the NPC settlement. After a rebellion there it no longer leads anything
- NPC auto-research (`researchForNPCs()`): once a year, every faction that leads a settlement and isn't the player's buys the cheapest research it can, once per faction. That includes the new leader of a village of the player after a rebellion (question 34, decided 2026-12-18); before, only `settlements[1]` researched
- `this.warningsShown` — `Set` tracking which first-time warnings have been shown (keyed by `warningType_settlementName`). `this.warningMessages` keeps the message of each. When a warning is gone while its message is still unread (moving workers in two steps: "3 unemployed workers" when nobody is), `updateWarnings()` takes the message back (`takeBackUnreadMessage()`: out of `gameMessages`, `messageLog` and the web game's message log panel, `Logger.inGameLog`; question 90) and forgets that it was shown, so it comes again if the warning does. The food shortage warning needs the food ration to be below half of the ideal *and* below the ration the player chose: a low ration that was chosen with food in store is no shortage
- `this.isGameOver` — boolean; set to `true` when player loses all settlements
- `this.tradeAgreements` — array of active `TradeAgreement` instances (max 2)

### Module-level constants
- `ALL_TRAIT_CLASSES` — flat array of all trait constructors from all 5 trait group arrays (for `playerTraits` name lookup)

### Construction
Constructor signature: `constructor(scenario, startNumbers = [])` — `scenario` is an optional plain config object from `scenarios.js`. The constructor only calls `setUp(scenario)`, with `Math.random` replaced by one that keeps its numbers in `startNumbers` (`withRepeatableRandom`).

**Start day 1 again**: `startAgain()` stops the old clock for good and returns `new Game(this._scenario, this.startNumbers)`: the same random start (names, NPC culture and traits, the harvest, when events are first checked). Everything the player did is gone, also the chosen traits, so the clock waits for them again. Random numbers drawn after the constructor (events, battles) are new ones. `App.js` swaps the game and gives `GameUI` a new `key`, so the screen starts afresh too. The HUD shows the button only while `playerActions.startOver` allows it.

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

**Direct snap subscriptions on `happiness` and `health`**: For each settlement, a callback is subscribed directly to `s.happiness` and `s.health` at priority 1000. Whenever either variable recalculates (triggered by any modifier change — rationing, workers, events, etc.), the callback calls `forceResetTrend()` to snap `trendingValueAtTurnStart` to the new target immediately. This means any UI change the player makes before pressing Play is reflected instantly in the displayed health/happiness values, as if the settlement had always been in that state. A re-entrancy guard (`snappingHappiness` / `snappingHealth` boolean flags) prevents `forceResetTrend()` from re-triggering itself. Both subscriptions are removed on the first tick (`stopSnapping`), which is day 2 for the player: the clock starts at 0, shown as day 1. (They used to stay until tick 2, so an event on day 2, such as a raid, still made happiness and health jump.)

**Priority 1000 — `snapTrendsOnDayOne`** (timer subscription): fires on tick 1 only. Calls `forceResetTrend()` on all settlements' `happiness` and `health` after all supply/demand calculations have run for the first tick.

**Priority 999 — `stopSnapping`** (timer subscription): fires on tick 1 only, after `snapTrendsOnDayOne`, then unsubscribes itself, `snapTrendsOnDayOne`, and the direct snap subscriptions from `happiness`/`health`.

**Priority `bankingOrder.startSharing - 1` (-2) — `restoreOnDayTwo`** (timer subscription): fires on tick 1 only (day 2 for the player), then unsubscribes itself, and removes the population freeze modifiers. It runs after all the banking of that tick, so day 1 is banked with the population frozen, and from day 2 on the population changes every day; day 2 already shows what it will be at the end of day 2, as on any other day (question 73, decided 2026-12-18). It used to fire on tick 2 at priority 999, before the banking, so the population didn't move from day 1 to day 2, and day 3 showed the change of two days at once.

**Population freeze**: `min` and `max` modifiers (both clamping to 1.0) are added to each settlement's `populationSizeChange` at construction time. This prevents any population change on day 1. Both modifiers are removed by `restoreOnDayTwo` on tick 1, after the banking.

**`TrendingVariable` is not modified**: the snap behaviour is entirely implemented in `game.js` via subscriptions and `forceResetTrend()`. `TrendingVariable.trend()` behaves normally at all times.

### `_applyScenario(scenario)`
Called at the end of the constructor when a scenario is provided. All game systems are fully wired before this runs. Steps (in order):

1. **Building sizes** — calls `building.forceNewSize(targetSize)` for each entry in `scenario.startingBuildingSizes` (by building id, see `settlement/knowledge.md`); also sets `building.unlocked = true` if size > 0
2. **Building upgrades** — calls `building.upgrade(resourceStorages, force=true)` sequentially up to the specified upgrade index for each entry in `scenario.startingBuildingUpgrades`
3. **Starting resources** — sets the amount of each resource in `scenario.startingResources` (not on top of the default). After the upgrades, as those can destroy the old output resource
4. **Pre-research** — for each name in `scenario.preResearched`, sets `item.researched = true` on the faction tree item and calls `faction.shareResearch()` for its settlements
5. **Pre-arm soldiers** — calls `settlement.armSoldiers(unitResource, count)` for each entry in `scenario.startingArmy` (weapon resources must already be in storage from step 3)
6. **Player traits** — if `skipTraitSelection`, fills all 5 trait groups using `scenario.playerTraits` names (looked up case-insensitively) or falls back to first available trait in each group
6b. **Player religion** — if `scenario.playerReligion` is set, looks up the religion class by name across all Religion subclasses and calls `playerCharacter.changeReligion(new ReligionClass())`
7. **Bandit raid ban** — if `scenario.banditRaidBanDays !== null`, sets `banditRaidEvent.bannedUntil`
8. **Force events on day 1** — adds a priority-998 timer subscription that fires on tick 1, directly calls `event.fire()` for each named event class
9. **Research rate multiplier** — adds a multiplication modifier to Library `productivity` (if Library exists)
10. **General productivity bonus** — adds a multiplication modifier to `playerSettlement.generalProductivity`
11. **Legitimacy bonus** — adds an addition modifier to `playerCharacter.legitimacy`
12. **Event ban until day N** — sets `event.bannedUntil = scenario.eventBanUntilDay` on all player settlement events where the new ban is longer than the existing one
13. **Starting labour time** — if `scenario.startingLabourTime != null`, sets the labour time `ResourceStorage` base value to the specified amount (500 = intended, 1000 = easy)
14. **Starting rations** — `scenario.startingRations` (`{[resourceName]: ration}`, 1 = full) sets the base value of the ration as the player would (`rationsDemanded`); an unknown name is a warning. The bandit scenario starts at `TUTORIAL_STARTING_RATION` (0.6, the tutorial's "around 0.6 at the start") for food and coal (question 69). Custom Scenario keeps the preset's rations (no slider)

After `_applyScenario` returns, the constructor immediately calls `this.settlements[0].adjustJobs()` to auto-staff any pre-built buildings before the player hits Play, and once more after the day 1 population freeze, which can add a few people. One pass each is enough: repeating it never changed anything in 53 combinations of scenario, terrain and population. This only runs when a scenario is provided (i.e. never for the bare default new game).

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
Called every tick. Calls `triggerChecks()` of the `globalEvents`.

### `addGameMessage(message)`
Pushes `message` to both `gameMessages` (transient modal queue) and `messageLog` (permanent log with `{text, day}` entries). All game messages should go through this method. A message that hasn't been read can be taken back (`takeBackUnreadMessage()`, out of the pop-ups and both logs, the `Logger`'s `fileLog` keeps it) or reworded (`rewordUnreadMessage()`): for the warnings, see `warningsShown`. `logMessage(message)` only adds it to the log, without a pop-up: for what the player just did, such as goods destroyed by an upgrade.



### `handleRebellion(settlement, goldTaken, rebellionSupport)`
Calls `addGameMessage()` with rebellion text. `rebellionSupport` is the total rebellion support that made it rebel (`valueAtTurnStart`, read by `rebel()` before the new leader, whose support starts again from 0): it is in the message, and in `game.rebellions`, the lines that the game-over pop-up (and the command line) show, as the settlement's screen can't show it any more. If `playerCharacter.settlements.length === 0`, calls `addGameMessage()` with game-over text, calls `gameClock.forceStopTimer("game over")`, and sets `isGameOver = true`.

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
Mid-game playtest scenario used as the **base** for Custom Scenario mode. Provides buildings, research, army, and traits. Everything it builds or upgrades is researched, also what that needs first (checked in `game.test.js`). `ScenarioSelectUI` spreads this into the final config when Custom Scenario is selected, then overwrites the fields the player has customised. `banditRaid` is defined as `{ ...testScenario, forceEventsOnDayOne: [BanditRaid.name], banditRaidBanDays: 0 }`.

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
- **Buildings** (default collapsed): size slider per building + upgrade pill buttons when size > 0; uses `CUSTOM_BUILDINGS`. A building that the preset doesn't mention shows the size of a new village (`startingBuildings` in `settlement.js`). The slider stops at the limit of the game on the chosen terrain (`Terrain.getMaxSize()`), or else at `maxSize`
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
- `stopTimer()` checks `!this.isForceStopped()` before clearing the interval, so if force-stopped, `stopTimer()` is a no-op: pausing during a forced stop does nothing. `unforceStopTimer` restarts a clock that was running once the last forced stop is lifted (`this.started = false; this.startTimer()`), and ignores a reason that isn't there

### Developer Notes
- **Force-stop on first day**: ✅ **Implemented**. `Character` constructor calls `gameClock.forceStopTimer(reason)` when `isPlayer=true`. `checkTraitsComplete()` is called after every `addTrait`/`removeTrait`; it releases the stop once all 5 trait groups are filled, and re-applies it if a trait is removed leaving a group empty.

---

## `seasons.js`

```js
export const daysInYear = 12;  // IMPORTANT: not 365
export const seasons = ['spring', 'summer', 'autumn', 'winter'];
```

`seasonToTempFactor(season)`: returns -1 (winter), 0 (spring/autumn), 1 (summer). Used for coal demand adjustment.

- `daysInSeason` (3), `seasonOfClock(clockValue)` (the same as the clock's `translatedTime.season`), `nextSeason(clockValue)`: `{season, inDays}`, 1 is tomorrow
- `coalNeedFactor(season)` = 1 - `coalNeedPerWarmth` (0.5) × warmth: 1.5 in winter, 0.5 in summer. `coalNeedFactors` are the same as Variables, one per season, so that the tooltips show where the number comes from. `Settlement.adjustCoalDemand()` sets the base value of the ideal coal ration to them; the HUD and the tutorial show them (open question 38)

---

## `rolling.js` — Dice System

Four outcomes: `majorSuccess`, `success`, `failure`, `majorFailure`.

### `rollSuccess(successChance, majorModifier=0.33)`
One roll, divided over major success, success, major failure and failure (in that order) with exactly the chances of `getProbabilities()`.

### `getProbabilities(successChance, majorModifier)`
Returns object with probability of each outcome. Also used in event choice tooltips. A `successChance` below 0 or above 1, which skills can cause, counts as 0 or 1.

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
- `fameTrait`: JoustingChampion, Orator, Officer, PoliticalVeteran, SuccessfulMerchant
- `trinketTrait`: Regalia, Ledger, Sword

`TraitScaler = 0.1` — base unit for skill bonuses from traits.

`_nameIsDefault`: boolean flag on `Character`, initialized to `true`. Set to `false` when the player manually edits the character's name in `CharacterComponent`. Used by `changeCulture()` to decide whether to auto-rename.

`changeCulture(culture)`: deactivates old cultural traits, activates new ones; if the current religion is no longer compatible with the new culture, resets religion to the new culture's default. **Auto-rename on culture change**: if this is an actual culture change (not the initial assignment at construction — detected by `!!this.culture` before the change), and `this._nameIsDefault` is `true`, the character is renamed to a random culture-appropriate name via `getRandomCharacterName(this.culture)`. Similarly, each owned settlement with `settlement._nameIsDefault === true` is renamed via `getRandomSettlementName(this.culture)`. The `_nameIsDefault` flag is NOT cleared after auto-rename — further culture changes will keep renaming until the player manually edits the name.

`changeReligion(religion)`: deactivates old religious traits, sets `this.religion`, activates new religious traits on all current settlements.

### `Culture` (abstract)
Subclasses: `Celtic`, `Roman`, `Byzantine`, `Germanic`, `Viking`. Each defines `getTraits()` returning a list of `Trait` objects.

**Celtic traits**: elected kings (legitimacy ×0.95), druidic traditions (Apothecary ×1.25, health ×1.03), foresters (LumberjacksHut ×1.15, HuntingCabin ×1.1)

**Roman traits**: dying empire (legitimacy ×0.95), obsolete military tactics (strategy ×0.85), academic traditions (Library ×1.2), roman plumbing (health ×1.05), rhetorical training (diplomacy ×1.1)

**Byzantine traits**: state bureaucracy (admin +0.15), merchant civilisation (tradeFactor ×1.2), incessant infighting (rebellionSupport ×1.5: only the rise, not `rebellionDecay`)

**Germanic traits**: modern tactics (strategy ×1.15), bane of the empire (legitimacy +0.05), barracks emperors (rebellionSupport ×2.0: only the rise, not `rebellionDecay`), hunters (HuntingCabin ×1.2), good brewers (Brewery ×1.15), decentralised administration (admin ×0.9)

**Viking traits**: warrior society (strategy ×1.25, generalProductivity ×0.93), legitimacy through blood (legitimacy −0.08), feared (tradeFactor ×0.8), weaponsmiths (WeaponMaker ×1.35)

`Cultures` export: `{ Celtic, Roman, Byzantine, Germanic, Viking }`.

### `Religion` (abstract)
Parallel to `Culture`. Each subclass defines `getTraits()` returning a list of `Trait` objects. Traits are activated/deactivated on the character exactly like cultural traits.

Subclasses: `CelticPagan`, `GermanPagan`, `Christianity`, `RomanPagan`, `CelticChristianity`, `NorsePagan`.

**CelticPagan traits**: personal gods (happiness ×1.05), decentralised religion (Church ×0.85)

**GermanPagan traits**: personal gods (happiness ×1.05), decentralised religion (Church ×0.85) *(identical to CelticPagan for now)*

**Christianity traits**: render unto caesar (legitimacy +0.05), organised religion (Church ×1.25)

**RomanPagan traits**: state religion (legitimacy +0.05), elite religion (happiness ×0.95)

**CelticChristianity traits**: pagan syncretism (happiness ×1.03), render unto caesar (legitimacy +0.025)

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
- `Character.setFaction(faction)`: leaves the old faction (`leaveFaction`), joins the new one (`joinFaction`) with all its settlements, whose income and bankruptcy then belong to the new faction (`Settlement.followFaction()`), and swaps the faction traits. The settlements keep their research, and the new faction learns what only they had (`learnResearchOf`). Nothing in the game changes faction yet

### `checkTraitsComplete()`
- Called after every `addTrait` and `removeTrait` on the player character
- Checks whether all 5 `traitGroups` slots are non-null/undefined
- If all filled: calls `gameClock.unforceStopTimer(reason)` (only if the stop is currently held)
- If not all filled: calls `gameClock.forceStopTimer(reason)` (only if not already held)
- No-op for NPC characters (`isPlayer=false`) or characters without a `gameClock`

### `Faction` — Treasury
Each faction has its own gold, the player's just happens to be shown in the HUD.
- `settlements`: getter, all settlements of all members. `settlementsChanged()` has to be called when that list changes; `Character.addSettlement()`/`removeSettlement()` do
- `treasury`: `Cumulator` with two `SumAggModifier`s, `totalMarketIncome` and `totalAutoSellIncome`, which sum the `market` of each settlement. It banks right after the storages, see `bankingOrder` in `settlement/allocation.js`
- You can't spend past 0 (questions 35 and 58): `goldForPurchases` = `treasuryAtStartOfDay` (the treasury's base value, set when it changes) + today's sales income (`market.totalSellIncome`) + overflow income, at least 0. `wantedPurchaseCosts` sums `market.totalWantedBuyCosts` (what everything chosen would cost, after the room in the storage), at least 0.001 so that nothing is divided by 0. `shareOfPurchasesPaid` = gold ÷ costs, at most 1. Each settlement's `shareOfPurchasesPaid` follows it (`followFaction()`), and multiplies every `buyAmount` of its market (`wantedBuyAmount` × share). So the treasury ends the day at 0 at the lowest, from trading
- `bankrupt`: Variable, 1 while the treasury is negative (below -1e-9, as spending exactly all the gold can end a hair below 0), back to 0 once it is above 0. Each settlement has its own `bankrupt` Variable that follows the one of its leader's faction, and stops market purchases
- NPC factions start with 0 gold. After a rebellion the settlement belongs to a new faction, which takes half of the gold of the old one (but none of its debt)
- `addToTreasury(amount, reason)` (also on `Settlement`, for the faction it belongs to): adds `amount` directly to `treasury.baseValue`. For **one-off income or costs** only, e.g. nomad robbery gold, or bandit tribute (negative `amount`, which can leave the treasury negative, i.e. bankrupt). **Do NOT use this for recurring per-tick income** — that must be a Variable modifier on `treasury` so it appears in the tooltip breakdown.

Tested in `faction.test.js`.

### `Faction` — Research System
- `researchTree`: one `createResearchTree()` call per faction; this is the canonical tree the player interacts with
- `getTotalResearch()`: sums `resourceStorage.amount.baseValue` for `Resources.research` across all member settlements
- `canResearch(research)`: checks `research.researched`, sequential unlock (previous item in category must be researched), and `getTotalResearch() >= researchCost`
- `activateResearch(research)`: drains cost proportionally from each settlement's research storage via `oneOffDemand`; marks faction item `researched = true`; then `shareResearch()` for each member settlement
- `shareResearch(settlement)`: applies the bonuses of everything that the faction has researched and the settlement's own `research` tree doesn't have yet. Used by `activateResearch`, pre-research of scenarios, `Character.addSettlement` (a settlement that joins gets everything) and `joinFaction`
- `learnResearchOf(settlement)`: the faction learns, for free, the research that only a settlement that joins has (decided 2026-12-18, question 21). `addSettlement` and `joinFaction` call it, and then `shareResearch` for all settlements of the faction, so the others get it too. Nothing is applied twice, as each settlement's own tree remembers what it has
- After a rebellion the rebels' new faction starts with a copy of the research of the old one (`copyResearchOf`), so the settlement keeps exactly the bonuses it had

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
- `copyCulture(character)` / `copyReligion(character)` create new instances by finding the matching class — works but creates a fresh instance losing any runtime state

---

## `events/` — Event System

| File | Purpose |
|------|---------|
| `event.js` | `Event`, the `EventChoice`s, and the `EventEffect`s (effects on the event itself) |
| `settlementEvents.js` | All events, besides the bandit raid |
| `banditRaid.js` | `BanditRaid`: the choices, and what a battle or raid does to the settlement |
| `battle.js` | `Battle`: the rules of one battle. Knows nothing about events |
| `EventComponent.js`, `BattleUI.js`, `RaidReport.js` | The pop-ups |
| `index.js` | What the rest of the game imports, and `createSettlementEvents()`: the list of all events of a settlement |

### How to write a new event

Extend `Event`, pass the numbers to the constructor, and say in `occur()` what happens. Then add the class to the list in `createSettlementEvents()`, and to the tests in `events.test.js` (two of them list all events).

```js
export class GoodOmen extends Event {
    static name = "GoodOmen"; // So that scenarios can find it in a production build too
    constructor(props) {
        super({ name: "good omen", checkEvery: daysInYear*2, variance: 0.4, chance: 0.3, eventDuration: daysInYear/2, ...props });
    }
    occur(settlement) {
        return { effects: [new HappinessBonus({ name: "good omen", amount: 0.05, type: addition })] };
    }
}
```

That is all: the event ends by itself, its effects are undone, and the player can read about them. `checkEvery` is in days, on average; `variance` is how much it varies; `chance` is the chance that it happens at such a check.

If the player has to decide something, add `forcePause: true` to the constructor and return `choices` too:

```js
    occur(settlement) {
        const gold = Math.round(5 + 10*Math.random()); // Rolled once, as occur() is called once each time
        return {
            text: "A monk asks for a donation",
            choices: [
                new EventChoice({ name: "Send him away" }),
                new EventChoice({
                    name: `Give him ${gold} gold`,
                    effects: [new TemporaryHappinessBonus({ name: "generous to monks", amount: 0.05, duration: daysInYear })],
                    onChosen: () => settlement.addToTreasury(-gold, 'donation to a monk'),
                }),
            ],
        };
    }
```

- **How long effects last**: a normal bonus ends with the event, or with the event it was chosen in. A `Temporary*Bonus` fades over its own `duration`, also after the event. Population and building size changes are permanent.
- **Deaths**: use `ChangePopulationBonus.countDeaths(settlement, number)` for how many die, so that the text never says more than there are. A part of a person is always left: the population is never 0, as homelessness is divided by it. (Soldiers killed in battle leave at least 1, see `Army.kill()`.)
- **Something that isn't a bonus**: for a choice use `onChosen`. For the event itself just do it in `occur()` (see `RatsInStorage`), but prefer a bonus, as that also gives the text for the player.
- **Only sometimes possible**: override `canFire(settlement)` (see `Blizzard`).
- **A choice with a chance of success**: `ProbabilisticEventChoice` with `getSkillChance(baseChance, skill)` (see `WolfAttack`). Its text names all four results with their chances, as the player is told which one was rolled: without effects of its own a major one "does the same as" the plain one, and a result without effects "has no effect".
- **A choice that depends on what the player does while deciding**: use a function that returns the choice, or nothing if it isn't possible (see "Rob them" in `NomadsArrive`). It is called on every render, so don't create Variables in it that depend on other ones. The other choices are made once.
- **A different duration each time**: `this.eventDuration.setNewBaseValue()` in `occur()` (see `Pestilence`).
- **Remembering something about this time**: return it from `occur()`, and it is on `this.occurrence` (see `harvestSuccess`). Don't make it a field of the event.
- **A choice that is sometimes not possible**: give it `refuse: () => reason or null`. `playerActions.chooseForEvent` refuses it with that reason, and the pop-up disables its button (see the bandit raid).
- **Numbers in the text that follow the game**: `text` can be a list of lines, with `{key}` for the Variable `vars[key]` (returned from `occur()` too). `getText()` fills in the numbers (`fillInVariables()`), `getText({ withVariables: true })` gives `{ text, vars }` lines, which the pop-up shows with `TextWithVariables` (`RaidReport.js`, also used for the battle log), so the numbers have their tooltips. The CLI finds them with `inspect <event name>/<key>`.

### How an event works

`occur()` returns an *occurrence*: what happened this time (`{text, effects, choices}`). `fire()` stores it in `this.occurrence`, along with the choice that was made (`chosen`). It replaces the last one, so nothing is left over from that.

- `triggerChecks()` runs every day: ends the event if its time is up, and fires it if it is checked today, `eventShouldFire()` (`canFire()` and the `chance`), and it isn't banned
- `fire()`: undoes what is left of the last time, calls `occur()`, applies the effects, and stops the clock for `forcePause` or `pause` (the player can start the clock again after `pause`)
- `applyChoice(choice)`: calls `onChosen()`, applies the effects, and lets the clock run again, unless the choice has `keepsPaused`
- `end()`: undoes the effects. The occurrence can still be read
- `getText()`: the text of the occurrence, a header and the effects. The header counts down ("will last for 3 days"), says "is over" once it has ended, and only mentions effects if there are any
- `applyEffect(effect)`: every effect that should end with the event goes through this, which remembers how to undo it
- `setEventBan(days)`: the event can't happen for a while. The harvest isn't affected by the bans in scenarios, as those are only for `settlement.settlementEvents`

To see events quickly, set `forceLastCheckedDebug` and `forceFireEvents` at the top of `event.js` to true: then every event happens on day 2.

`EventEffect`s are `ChangeEventDuration` (multiplies it, until the event ends) and `TemporaryEventDisabled` (bans the event, or another one given as `otherEvent`; not undone at the end). **Opposite events** (question 85): `createSettlementEvents()` links "hunting game surplus" and "dry hunting lands" through `event.opposite` (null by default); each adds `blockOpposite(this)` to its effects, a `TemporaryEventDisabled` that bans the other for its own duration. So the other can't start while it lasts, nor on the day it ends (a ban ends after its last day), and the pop-up says so. `eventDuration` is rounded to whole days, to the nearest (a `roundTo` modifier of 0 decimals in the `Event` constructor): an event ends on the first day that it has lasted its duration, so before, 5 days × 0.85 = 4.25 still ended after 5 days. Now it is 4. Half a day rounds up (2.5 → 3), as it did before, so the halved durations didn't change.

### The events

Only settlements of the player have events, so that a `forcePause` of an NPC settlement can't stop the game.

| Event | Checked every | Variance | Chance | Duration | Pauses | Notes |
|-------|---------------|----------|--------|----------|--------|-------|
| `CropBlight` | 1 year | 45% | 20% | 6 days | forced | |
| `LocalMiracle` | 4 years | 25% | 25% | 18 days | no | |
| `MineShaftCollapse` | 2 years | 50% | 20% | 1 day | forced | Only with an iron mine. Nobody dies if nobody works there |
| `Fire` | 3 years | 45% | 25% | 1 day | yes | Its text names the building that burned and its size before and after |
| `Pestilence` | 4 years | 35% | 25% | 5-7 days | forced | See below |
| `WolfAttack` | 3 years | 35% | 25% | 1 day | forced | |
| `CourtIntrigue` | 3.5 years | 35% | 35% | 1 day | forced | The legitimacy lost by a major failure lasts 5 years, as long as the plotting itself (`plottingDuration`; it was 15, question 95). The legitimacy won by a success still lasts 15 years |
| `WarmSpell` | 2 years | 40% | 30% | 6 days | no | Less coal demand |
| `MerchantBoom` | 3 years | 35% | 25% | 4 days | no | Text: "Merchants are passing through: trade is easier for a while." (question 92) |
| `HuntingGameSurplus` | 2 years | 40% | 30% | 6 days | no | |
| `DryHuntingLands` | 2.5 years | 40% | 25% | 8 days | no | |
| `Blizzard` | 1 year | 30% | 20% | 3 days | no | Only in winter. More coal demand |
| `RatsInStorage` | 2 years | 50% | 20% | 1 day | forced | Eats 10-20% of the food. Only if that is at least 1 (5 food or more) |
| `NomadsArrive` | 3 years | 40% | 25% | 1 day | forced | At most 10% of the population (but at least 3). Can only be robbed with enough army strength |
| `BanditRaid` | 4 years | 40% | 30% | 1 day | forced | Not in the first 2 years. See below |
| `HarvestEvent` | 1 year | 0 | 100% | 1 year | no | Belongs to the game, see below |

### `Pestilence`

Rolls a severity of 1-3 and a success roll, and calculates the damage with Variables, so that the player can see it in the tooltip of health.

| Variable | Formula | Values |
|---|---|---|
| severity scale | | 0.6 / 1.0 / 1.6 |
| severity floor | `0.18 × severity` | 0.18 / 0.36 / 0.54 |
| raw health damage | `3 × 0.07 × (2 − 0.7 × successNumber) × scale` | varies |
| health damage | the larger of floor and raw damage, at most 1 | |
| health modifier | `1 − health damage` | multiplies health |

`successNumber` is `successToNumber(rollSuccess(0.5), 2)`: −3, −1, 1 or 3.

### `HarvestEvent`
- Covers all settlements with the same bonus objects, so every settlement has the same weather
- `occurrence.harvestSuccess = rollSuccess(0.7)`, shown in the HUD
- Farm productivity is `0.95 + 0.05 * successToNumber(result, 3)`: 1.15 / 1.0 / 0.9 / 0.75 for major success / success / failure / major failure. The food price changes by the inverse
- `forceGoodNextHarvest`: the next harvest is a success, but not a major one. For the `goodFirstYearHarvest` scenario field
- Tells the player about it with `addGameMessage`, with the same words as the top bar (`successToQualityText()`: Great, Good, Poor, Very poor)

### Bandit raid and battles (§4.4+4.5)

The player can pay tribute, fight, or do nothing (then they raid). `occurrence` also has `tributePaid`, `raidSummary` or `battle` then, depending on the choice, for the pop-up.

The text of the raid gives the stakes before the player chooses (question 63): how many bandits come and what they are made of, the army strength, the tribute, what a battle, fleeing and doing nothing cost. Its numbers (`bandits`, `tribute`, `armyStrength`) are Variables (`occurrence.vars`) that follow the settlement while the player decides (e.g. arms people). Once the raid is answered, its text is no longer shown (`textOnlyUntilAnswered`, an `Event` field, false for other events): only "You chose to ..." and the report, which don't change (question 91). The constants of a raid are `RAID` and `BANDITS` (`battle.js`), so the text and the rules can't differ.

- **How many bandits** (question 57): `bandits` = 0.15 × population + 0.25 × army strength^0.75, rounded down (`BANDITS_PER_INHABITANT`, `BANDITS_FROM_ARMY`, a `scaledAddition` of the settlement's `armyStrength`). They grow with the army, but more slowly, so a larger army pays off. For small armies they are about as many as before (when it was the larger of 0.15 × population and 0.8 × soldiers): 60 people and 10 iron spears give 10 (was 9), the bandit scenario 14 (was 14); 100 soldiers 17 instead of 80. Made once per event (`getStakes()`), and the battle takes the number when the player chooses to fight.
- **Tribute**: `tribute` = 0.8 gold × population, rounded. Refused when the treasury (its base value) has less (question 58). The top bar shows the treasury at the end of today, with today's trade, so when that is more the refusal says that today's sales only come in at the end of the day (play test round 3: "you have 22.55" while the bar showed 36.85). What can be paid has not changed.
- **Fight them off** is refused without soldiers (question 59).

**`Battle`** (`battle.js`): `advance(action)` plays a round. `buildPlayerArmy()` and `buildBanditArmy(numBandits)` make the `Army`s, each with `bows` and `melee` `Troops`.
- **The player's strength includes the strategy of the leader** (question 53), as the army strength of the Military tab: both troops are multiplied by `settlement.armyStrengthStrategyModifier.variable`, the same Variable. So the total at the start is `settlement.armyStrength`. `Battle.release()` (called by `closeBattleReport()`) removes this, and the chances' link to the leader's strategy, so nothing stays subscribed.
- **Every number of the battle screen is a Variable with a tooltip** (question 63): the effective bow (bow strength × (1 + ground advantage)), the total attack (melee strength + bow support, which is bow strength × bow effectiveness × (1 + ground advantage), `BOW_EFFECTIVENESS`), the fallen of each round (from the attack, ÷ attack per casualty, with what was left over from earlier rounds, rounded down, and what is carried over), the chance of success in strategy (`strategyChance`, the strategy within 0.1-0.85), the ground advantage (one modifier per change, limited to ±50%), and in the report `casualties`, `killed` (× `battleCasualtyDeathRate`, rounded) and `injured` (the rest), which `endBattle()` puts on the battle. The numbers of a round don't follow later changes: they are fixed modifiers (`fixed()`), as the troops' strength changes after it. The CLI finds them with `inspect`, e.g. "your total attack (round 2)" or "killed". "Injured" only tells the soldiers who fell but survived from the dead; they stay in the army (question 63).
- The phase is `skirmish` (the archers shoot at each other, after both leaders have rolled on strategy for a better position), then `clash` (everybody attacks; the fighters fall first, and once there are none left, the rest of the casualties are archers, already in the same round). The player decides when to move in, or the enemy charges when it has no archers left. The text of moving in (`describeAdvance()`) follows what the player's army is made of: archers holding their fire as the infantry advances, only infantry, or only archers with no infantry to protect them. A move of the other phase is refused with "Only in the <phase> phase" (`playerActions.battleMove`; `ALL_BATTLE_MOVES` lists all of them).
- Casualties are the attack divided by the strength needed per casualty (3 for bows, 4 in melee), so the stronger side kills more in absolute terms. Fractions carry over to the next round.
- The enemy flees when 25% of its strength is left. The player loses without any soldiers left, or after 8 rounds.
- `strength` of `Troops` has a modifier for each type of unit and one for the fraction that survives, so that the tooltip shows both. Use `takeCasualties()`, don't change `strength` directly.
- `strategySkill` is the Variable of the leader itself, so the tooltip shows where it comes from.
- `log` entries are `{ text, vars }`: each `{key}` in the text is a Variable that the player can hover over. Make them with `explained()`.

**`BanditRaid`**:
- `advanceBattle(action)` is called by the pop-up. When the battle has ended, `endBattle()` deals with the consequences and returns `battle.report`. The clock only runs again after `closeBattleReport()`.
- **Casualties**: a part dies (`battleCasualtyDeathRate`, default 0.4, from the scenario), the others are injured and simply stay in the army. The dead are divided over archers and fighters like the casualties were; within those the type of unit is random (`Settlement.killSoldiers()`).
- **After a victory the weapons of the dead are recovered** (`recoverWeapons()`): they go back into storage as weapons, except that a random 20-30% broke. What doesn't fit is sold like other overflow, up to the trade limit (`deliver()`), and the report says how many didn't fit (`didNotFit`). That is rolled once per battle, and the broken ones are rounded to the nearest whole number for each type of weapon. So with one or two weapons nothing breaks, or only sometimes. After a defeat or a flight they are lost.
- **`raid()`** happens if the player does nothing, loses or flees (the Flee button's tooltip says what fleeing costs, `describeFleeing()`). The bandits take everything that is kept in storage, including weapons, but not research, labour time or armed soldiers. They damage 1-3 flammable buildings and kill some civilians, more if the player fled. The report names each building as the player sees it, and says whether it was destroyed (size 0) or only damaged (with its sizes).
- The happiness and health penalties depend on the proportion of the population that was killed: soldiers and civilians, divided by the population before any of them died.

### Pop-ups
- `EventComponent`: the name of the event in the settlement header (red until read), and the pop-up, which opens by itself when the event happens. Shows `BattleUI` instead as long as there is an `occurrence.battle`. The tooltips of its move buttons come from `describeBattleMoves(battle, fleeing)` in `events/battle.js` (lines of `{ text, vars }` from `BOW_EFFECTIVENESS`, `MANOEUVRES` and the `strategyChance` Variables), which `options battle` on the command line shows as well (question 86).
- Both use `DraggableModal` (in `game_logic/`), which can be dragged by its title bar and resized.

### Developer Notes on Events

> These are intentions from `handwritten_notes.md`. Do not implement without confirmation.

- **Gradual event effect fade-out** *(deferred — document only)*: Rather than cutting event bonuses off abruptly when an event ends, effects should decay smoothly. The desired curve is heavily skewed toward the original value — the effect should barely change for most of the duration, then drop off sharply near the end before being cut. Suggested approach: a `TemporaryModifierBonus` with a curve like `f(t) = (1 - t^k)`, where `t` is proportion of duration elapsed and `k` is a large exponent (e.g. 4–6) so the value stays near 1 for most of the event and only falls meaningfully in the last ~20% of duration.
- **Wolf attack**: should depend on how much weaponry the settlement has available (currently fires regardless of military strength)
- **Fire event**: add a probabilistic outcome where high administration allows better building organisation. Also add an `EventEffect` that permanently increases `checkEvery` (fire prevention improves after a fire).
- An `EventEffect` that changes the `chance` of an event.
- **Pestilence health penalty**: the developer notes that the health penalty should NOT be temporary. Currently it ends with the event — this may be a design change or a bug. **Ask before changing.**
- **Landslide** (new event): spend money or face unhappiness.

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
- `setInspect(inspect)`: sets the current inspected object, pushes the previous one to the history (max 35). The same object twice in a row is one step
- `backOne()`: goes back one step in the history
- `subscribe(callback)` / `unsubscribe(callback)`: standard pub/sub

**Log calls in codebase (42 total):**
- `game.js`: game construction, treasury bankruptcy/recovery, NPC research, scenario application, day-2 cleanup, treasury additions, global event firing, rebellion, game over
- `events/`: event fire/end/choice applied, harvest result, crop blight, pestilence severity, nomads choices, bandit tribute, battle win/loss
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

**Dynamic (new)**: call `this.addVariableGetters([getter1, getter2, ...])` in the constructor, where each getter is `{ key: string, get: (props) => Variable }`. On mount AND on every `componentDidUpdate`, the getters are re-evaluated against the current props. If any variable identity has changed, old subscriptions are torn down and new ones are set up. A getter may return nothing (e.g. a resource without `overflowLost`). Use when props (e.g. `props.character`) can change after mount.

React reuses a component when the player chooses another settlement or character: the same `SettlementComponent`, `BuildingComponent` etc. get new props. So use getters for anything that comes from the props, and read the props in `childRender()`, never a copy made in the constructor. All components that show a settlement, character or faction do so now (checked in `settlementUI.test.js`).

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

### `describeChange(what, amount, isFactor = true)`
The text of every effect (bonuses, traits, events, research): "Increase productivity of farm by 15%", or "Decrease ... by 15%" when it is negative. `isFactor` false for amounts that are added ("Decrease size of farm by 1").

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
- **Sticky header block**: a single `position: sticky; top: 0; zIndex: 100` div (with `ref={this._stickyHeaderRef}`) contains the HUD, `WarningBanner` (its warnings and their first-time messages come from `updateWarnings(game)` in `warnings.js`, which the command line calls too. An unread warning message follows the numbers, in place and also in the message log ("2 unemployed" becomes "4 unemployed", play test round 3); one that is gone before it was read is taken back, but stays in the log), and back/forward nav buttons — all three stick together at the top when scrolling. `_stickyHeaderRef.current.offsetHeight` is measured on each render and passed as `stickyHeaderHeight` prop to `MainUI` → `SettlementComponent`, so the settlement sticky header always clears the block exactly.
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
- Under the harvest: when the next season begins and how much coal it needs, "Winter in 3 days (coal ×1.5)" (`seasonCountdownText()`; the factor is a `VariableComponent` of `coalNeedFactors`). Open question 38: three testers ran out of coal in their first winter
- Treasury: 🪙 prefix, 22px bold serif, `CumulatorComponent` showing current value and expected change
- **Play**, **Pause** and **Next Day** buttons: filled with the `accent` colour when they are allowed (see `playerActions.js`), else disabled. While the clock is force-stopped, the tooltip says why
- **Start day 1 again**: only shown before the first day has passed, and when `GameUI` got `replaceGame` from `App.js`

### `mainUI.js` — `MainUI`
- Subscribes to `internalTimer` (re-renders on every internal tick)
- Renders `SettlementComponent` if selected is a `Settlement`
- Renders `CharacterComponent` if selected is a `Character`

### `TutorialUI.js` — Tutorial / How to Play Page

Pure React component (no Variable subscriptions). Accessed via 📖 How to Play in the side panel.

**Sections:**
1. **UI & Principles** — tooltips (with interactive nested tooltip demo), circular variable connections (diagram), trending variables (live animated demo with target buttons)
2. **Gameplay** — character creation, job assignment, buildings, research, trading, rationing; a year is 12 days, a season 3, and the coal of winter and summer (from `seasons.js`); bandit raids happen, and a tribute costs about `TRIBUTE_PER_INHABITANT` (0.8, exported by `events/banditRaid.js`) gold per inhabitant, or keep soldiers (open question 83)
3. **Starter tips** — noble privileges, 0.6 rations and then check that popular support is still positive (open question 69), wooden huts, and that the charcoal kilns burn wood, so keep some after that upgrade for a hunting cabin or toolmaker (open question 84; the names come from the building and resource classes), other early-game advice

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

### `events/`
- `Event.triggerChecks` fires after `checkEvery` ticks
- `Event.isActive` returns correct value
- `Event.daysLeft` returns correct remaining days
- `Event.fire` applies bonuses to settlement
- `Event.end` removes bonuses
- `Event.applyChoice` activates choice effects and unpauses
- `ProbabilisticEventChoice.roll` returns correct effects per roll
- `HarvestEvent` fires every 12 ticks
- `setEventBan` prevents firing within ban period

### `save_load.js`
- Round-trip: `loadGame(saveGame(game))` preserves `baseValue` and `currentValue`
- Circular references serialize and deserialize correctly
- `hasInit: true` objects have `init()` called after deserialization
- Unknown class types fall back gracefully
- `Date`, `Set`, `Map` serialize and deserialize correctly
