# Settlement System

Settlement management, resource production, buildings, market, research, and terrain. All files in `src/game_logic/settlement/`.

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
| `settlement.js` | `Settlement` class |
| `settlementUI.js` | `SettlementComponent` (tabbed UI) |
| `army.js` | `Army` class: the soldiers of a settlement |
| `militaryUI.js` | `MilitaryComponent`, the Military tab |
| `building.js` | `Building`, `ResourceBuilding`, all concrete building classes |
| `allocation.js` | Who gets how much: `groupIntoRounds()` + `shareOut()` (plain calculation), `ResourceAllocator` (connects it to Variables), `bankingOrder` of a tick |
| `allocation.test.js` | Tests of the calculation, its random cases, and its tooltips |
| `resource.js` | `Resource`, `ResourceStorage`, `Resources` constants |
| `military.js` | `MilitaryUnits` static class — attack values, weapon costs, unit name lists |
| `bonus.js` | `Bonus` hierarchy: settlement bonuses, character bonuses, temporary bonuses |
| `market.js` | `Market` class + `MarketResourceComponent` |
| `rationing.js` | `getBasePopDemands()`, `applyRationingModifiers()`, `RationingComponent` |
| `research.js` | `Research`, `ResearchComponent`, `createResearchTree()` |
| `terrain.js` | `Terrain` subclasses + `TerrainComponent` |
| `default_buildings.js` | Dummy building instances for price calculation |
| `faction.js` | *(empty / unused — Faction is in `character.js`)* |
| `settlementUI.test.js` | Every tab renders, and its main buttons work |
| `settlement.test.js` | Unit tests for the settlement subsystem (75 tests) |
| `resource.test.js`, `production.test.js`, `resource_flow.test.js` | How the resource system should work: one storage, buildings together, whole games |
| `resource_quirks.test.js` | What the resource system does today in odd cases, and its known bugs |
| `resourceTestHelpers.js` | Shared by those four |

---

## `settlement.js` — Settlement Class

### Construction Order (important for understanding dependencies)

The constructor calls one `setup...()` method for each group of things below. Their order decides in which order Variables notify each other, so changing it changes the results.

1. **Population variables**: `populationSizeDecline`, `populationSizeGrowth`, `immigrationFactor`, `populationSizeChange`, `populationSizeInternal` (Cumulator), `populationSizeExternal` (castInt of internal)
2. **Buildings**: Storage first (to get `storageSize`), then all resource buildings and other buildings
3. **Resource storages**: one `ResourceStorage` per `Resources` entry
4. **Job aggregators**: `totalJobs` and `jobsTaken` as `SumAggModifier` over `resourceBuildings`
5. **`generalProductivity`**: starts at 1; health/happiness/leader effects added later
6. **`happiness`** and **`health`**: `TrendingVariable`s; health affects growth/decline
7. **`unhealth`** = 1 - health (clamped 0..1)
8. **Population modifiers**: health and homelessness effects on growth/decline
9. **`generalProductivity` modifiers**: health invLogit curve, happiness invLogit curve
10. **`tradeFactor`**: starts at 0 (also its minimum); boosted by roads via rationing modifiers
11. **Research tree** and **pop demands** (`getBasePopDemands()`)
12. **Rationing loop**: for each pop demand, creates ration Variables and calls `applyRationingModifiers()`
13. **Housing tracking**: `totalHousedInternal`, `homelessInternal`, `homelessness`
14. **Job auto-assignment subscriptions**
15. **Terrain activation**
16. **`forceResetTrend()`** called twice each for health and happiness
17. **Ideal prices** and **Market** construction
18. **Settlement events** (`createSettlementEvents()` in `events/index.js`, only for the player)
19. **Leader assignment** via `setLeader()`
20. **Coal demand adjustment** subscription

### One-off Income

`addToTreasury(amount, reason)` is a method, for one-off income/costs (bandit tribute, nomad robbery). It uses the treasury of the leader's faction. Auto-sell income doesn't use it, that flows through the Variable modifier chain.

### Population System

```
populationSizeChange = (1 + growth - decline) * immigrationFactor
populationSizeInternal[t+1] = populationSizeInternal[t] * populationSizeChange
populationSizeExternal = castInt(populationSizeInternal)
```

- `populationSizeGrowth` base: 0.00035/tick; modified by health (scaledMultiplication, exponent 1.5 and 0.3)
- `populationSizeDecline` base: 0.00005/tick; modified by unhealth (two scaledAddition terms: "poor health" offset 0.267, "catastrophic health" offset 0.4) and homelessness
- `immigrationFactor` base: 1.0 (currently unmodified — immigration not yet implemented). As the subtraction of the decline comes before the multiplication, it scales the deaths too. An old comment said it would only scale growth
- `populationSizeInternal` is a `Cumulator` with `roundTo 4` modifier — population is tracked to 4 decimal places internally

### Happiness & Health

Both are `TrendingVariable`s:
- `happiness`: trendingRoundTo=3, trendingUpSpeed=0.1, trendingDownSpeed=0.2, smallestTrend=0.009, min=0
- `health`: trendingRoundTo=3, trendingUpSpeed=0.05, trendingDownSpeed=0.2, smallestTrend=0.009

Happiness modifiers (added via `applyRationingModifiers`):
- Food, coal, beer, wooden huts, brick houses, religion, entertainment, dirt/gravel/brick roads → additive happiness bonuses
- Homelessness → scaledAddition (scale=-0.75)
- Health penalty → multiplicative invLogit curve

Health modifiers:
- Food, coal, medicinal herbs → additive health bonuses
- Beer → negative additive health bonus
- Homelessness → scaledMultiplication (scale=-0.35, exponent=1.5)

`generalProductivity` modifiers from happiness/health:
- Health: invLogit curve, speed=3.5, max penalty=65% (bias=0.35, scale=0.65)
- Happiness: invLogit curve, speed=4, max penalty=25% (bias=0.75, scale=0.25)

### Rebellion System

```
support = happiness + localLegitimacy + diplomacyEffect - 1
rebellionSupport = max(-support, 0)   (the rise; culture traits multiply it)
rebellionDecay   = min(-support, 0)   (the fall; no trait touches it, question 76)
totalRebellionSupport (Cumulator, min=0) += rebellionSupport + rebellionDecay each tick
```

So positive support takes away from the total at the same rate as negative support adds to it, and the total decays back towards 0 while support is positive (decided 2026-12-18; before, the floor came before the sum, so the total could only go up). Traits that multiply `rebellionSupport` (Byzantine ×1.5, Germanic ×2) multiply only the rise: the fall is the separate `rebellionDecay`, so it is the same for every culture (question 76, decided 2026-12-18).

When `totalRebellionSupport.valueAtTurnStart >= 1`, `rebel()` fires:
- Creates a new `Character` with the same culture AND religion as the old leader (via `copyCulture` + `copyReligion`), with a culture-appropriate random name (via `getRandomCharacterName`)
- Calls `setLeader(newLeader)` — replaces leader and re-creates support/rebellion Variables
- The new leader's faction takes half of the old faction's gold, but none of its debt
- If old leader was the player, calls `handleRebellion(this, goldTaken, rebellionSupport)`, with the total rebellion support that made it rebel

`localLegitimacy` = leader's `legitimacy` Variable (additive). Leader's `diplomacy` adds a scaled bonus to `support` (scale=0.1).

**Important ordering in `setLeader()`**: `leader.addSettlement(this)` is called AFTER `rebellionSupport` is created. This ensures that cultural/religious trait bonuses targeting `rebellionSupport` (a `SimpleSettlementModifier`) are applied to the correct newly-created `Variable` instance. If `addSettlement` were called before `rebellionSupport` exists, those modifiers would fail silently.

### Job Assignment (`adjustJobs()`)

Called when `populationSizeExternal` or `totalJobs` changes (if `autoManageUnemployed` or `unemployed < 0`, see `adjustJobsIfNeeded()`), and after a building gets smaller (`addToBuildingSize()`, `SpecificBuildingChangeSizeBonus` of fires, raids and other events). The last is for auto-assign: the building's jobs drop first and its workers only after that, so the subscriptions come too early, while nobody is unemployed yet. (A subscription to `unemployed` itself hired in the middle of that, and gave one more worker than people.)

**Not during an upgrade or downgrade** (`peopleChangesHeld`): a building that makes something else stops making the old goods a moment before it makes the new ones. For homes that is a moment without homes, in which the population drops by a few. That used to send workers away for good (upgrading the mud huts took the 2 workers of the construction site), and could disarm soldiers. `upgradeBuilding()` now holds `adjustJobs()` and `Army.disarmSurplus()` until the change is done, and then calls both once.

Priority calculation per building:
- `-i/20` (prefer buildings earlier in array)
- `+filledJobs/totalJobs` (prefer buildings already staffed)
- `-amount/population` (prefer buildings whose output is low). It was meant to be `-0.2 * amount/storageMultiplier` for stored resources, but the code reads `storageSizeMultiplier`, which doesn't exist
- `+0.3` if building produces a pop demand resource
- `×1.5` or `×0.66` if pop demand resource (amplifies priority)
- `×0.1` unless `minPropDemandSatisfied` is exactly 0. Buildings without inputs always get it; an unstaffed building with inputs never does, as no demand counts as 0% satisfied. Most priorities are negative, so in practice this stops processing buildings from getting their first worker (quirk 4.11)

Loop: hires 1 worker at a time at the highest-priority building until unemployed=0 or no valid moves. Checks `alerts` before/after to avoid assigning workers to buildings that would trigger an alert.

**Deaths and jobs (question 62, decided 2026-12-18)**: when people die (battles, wolves, fires, pestilence, raids, bad health, any drop of the population), the unemployed go first: only once they are gone are there more workers than people. Then `removeWorkersInProportion()` takes the jobs from every building in proportion to its workers: each loses the whole part of its share, and the largest remainders one more (on equal remainders, the first in `resourceBuildings`). Before, it fired one at a time from the lowest priority, which was always the library first, then the lumberjack. At the end of the outermost `adjustJobs()`, `reportJobsLost()` writes one line in the message log (`logMessage`, no pop-up): "Village 1 has fewer people than workers, so 3 workers lost their jobs: 2 at the farm, 1 at the library." Only player settlements have a message log. It is the generic path, so it also writes that line for a death from bad health, and the battle or event that killed people still has its own message.

**Jobs lost as a building gets smaller** (play test round 3): its workers are cut to its jobs (the `max` of `filledJobs`) without a word, so `SpecificBuildingChangeSizeBonus` (fires, raids, other events) tells `recordJobsLostAsSmaller()`. `collectJobsLost(fn)` runs fn and then writes one line for everything lost meanwhile: `Event.fire()` and `Event.applyChoice()` use it, so a fire that burns the library and kills 2 says "2 workers of Village 1 lost their jobs: 1 at the library, as it got smaller; 1 at the farm, as there are fewer people than workers." Before, only the farm was named. Outside `collectJobsLost`, each is reported at once.

Near starvation, hiring someone can cost a life and firing them can save one. So the number of hires per call is limited (`hiresLeft`, 100 + twice the unemployed), or it would go on forever. Firing isn't limited, so there are never more workers than people, but a few people can be left without a job. Going on like that, the Variables stop updating at some depth, and `unemployed` lags behind: so `adjustJobs()` and `adjustOneJob()` count the unemployed themselves (`countUnemployed()`: population minus the filled jobs). With the lagging Variable, `adjustOneJob()` used to hire someone in every building.

The hiring order looks backwards, but **don't simply swap it: tested, and it plays worse**. See `plans/playtesting/job_priority_experiment.md`. (That experiment also swapped the firing order, which is now in proportion instead.)

#### Job priority experiment

`job_priority_experiment.test.js` plays the same games with different versions of the formula. It is skipped unless `JOB_PRIORITY_DIR` is set (other options: see the top of the file). From `dark_ages/`, in Git Bash:

```sh
mkdir -p C:/somewhere && export CI=true JOB_PRIORITY_DIR=C:/somewhere
run() { npx --no-install react-scripts test --watchAll=false --maxWorkers=2 --testPathPattern job_priority_experiment; }
for i in 0 1; do JOB_PRIORITY_MODES=auto,player JOB_PRIORITY_SEEDS=2 JOB_PRIORITY_SHARD=$i/2 run & done; wait
JOB_PRIORITY_REPORT=1 run   # writes report.txt and coal_cases.txt
```

That is two processes; don't start many more, as the machine has run out of memory before. Expect very roughly half an hour. The published results used 6 seeds for `auto,player` and 2 for `reassign`, which is slower per game. In a worktree under `.claude/`, Jest finds no tests unless you replace `--testPathPattern` with `--testMatch '**/job_priority_experiment.test.js'`. To try another version of the formula, add it to `INPUT_FACTORS`.

### Building Management

- `addBuilding(building)`: if `ResourceBuilding`, adds to `resourceBuildings` and adds `generalProductivityModifier`; otherwise adds to `otherBuildings`. Refuses a second building with the same `id`
- `name` is the kind of building, which effects of research, terrain, traits and events are for (all buildings of that kind). `displayName` is what the player sees, and follows upgrades (Mud Huts → Wooden Huts): use it in every text. `SpecificBuildingChangeSizeBonus` takes it as `displayName` for its text. `UnlockBuildingUpgradeBonus.getEffectText(settlement)` names the building as it is shown in that settlement ("Unlock the upgrade of the Wooden Huts to Brick Houses"); `Research.getEffectList(settlements)` passes the first one, and the CLI's `research` screen passes the faction's settlements as the research screen does. Change it with `setDisplayName()`, which renames the production as well ("Wooden Huts production"). `id` is one building: the same as the name, unless a settlement has two of a kind. Only the Mountains do: their extra coal mine is `Mountains.coalMineId` ("mountain coal mine"), shown as `Mountains.coalMineDisplayName` ("Mountain coal mine", open question 33; `AddNewBuildingBonus` takes a `displayName`). Vincent decided both coal mines stay (2026-12-17)
- `getBuildingById(id)`: one building. Use it for anything about one building: moves, scenarios, a change of size. `getBuildingByName(name)`: the first of a kind
- These don't check whether the player is allowed to do it; `playerActions.js` does
- `addToBuildingSize(building, direction)`: calls `build()` or `demolish()`
- `upgradeBuilding(building, direction)`: calls `upgrade()` or `downgrade()`
- `activateBonus(bonus)` / `deactivateBonus(bonus)`: apply a `SettlementBonus` to this settlement / undo it, via `this.activeBonuses` (see `bonus.js` below)

### Price System

`idealPrices` dict: maps resource name → idealised price from `DefaultBuildings`.
`localPriceModifiers` dict: maps resource name → Variable "local price factor of X" with price multipliers (e.g. the harvest), made on first use.
`recalculatePrices()` recomputes `idealPrices` and calls `market.setNewIdealPrices(idealPrices, priceFactors)`. `priceFactors` are the local price factors not equal to 1 in each ideal price (own and inputs, see `getLocalPriceFactors()`): the price tooltips show them after "ideal price: X" as "Including the local price factor of food".

### Army Strength & Military System

All of this is in the `Army` class in `army.js` (`settlement.army`). `Settlement` keeps the names below, which just pass it on.

- `this.armyStrength` — `Variable` summing unit count × attack value over the storages of all unit types (so it always matches the units), modified by leader strategy via invLogit (bias=0.8, scale=0.45, speed=3, priority exponentiation+1)
- `this.armyStrengthStrategyModifier` — the strategy `VariableModifier`, replaced by `setLeader()`
- `soldiers` — Variable, the total number of armed soldiers. Never more than the population: `armSoldiers()` refuses, and when the population drops `Army.disarmSurplus()` disarms the weakest, and says so in the message log (`settlement.logMessage`, only given to the player's settlement): what made the people fewer (an event, lost homes, rations) doesn't say it. `src/playtest/` reads that message as part of the cost of an action
- `armSoldiers(unitResource, count)` — converts weapons → armed soldiers. Like building, it may use the weapons at the end of today, as shown, and pays with `ResourceStorage.payToday()` (open question 37; before, the player action allowed it but `Army.arm()` checked the stock at the start of the day and armed nobody)
- `disarmSoldiers(unitResource, count)` — reverses conversion, returns weapons (`ResourceStorage.deliver()`). What doesn't fit is overflow, sold up to the trade limit and otherwise lost; `Army.tellOverflow()` writes in the message log how much of it is sold, for how much, and lost (the change of the market's `overflowSold`/`overflowLost`). Before, `Army.describeDisarm()` (`describeDisarm()` in `playerActions.js`) says what comes back and how much of it doesn't fit (`ResourceStorage.getRoom()`): "42 bows back, of which 38.34 don't fit in the storage: sold as overflow as far as the trade limit allows, or lost", in the tooltip of the -1 button, and in the command line's `options` and answer to `disarm` (play test round 4). The storage's `supply` is called "<good> added today", as it holds purchases, deliveries and these weapons too, not only production
- `killSoldiers(unitNames, count)` — soldiers who died in battle: removes them from the units and from the population. Returns the unit name of each of them
- `props.battleCasualtyDeathRate` — passed from `Game` constructor (from `scenario.battleCasualtyDeathRate`); forwarded to `BanditRaid` constructor. Controls what fraction of battle casualties are permanent deaths (default 0.4).

### Coal Demand Adjustment

`adjustCoalDemand()` is called on construction and every tick:
- Winter: `coal.idealAmount = 1.5`
- Summer: `coal.idealAmount = 0.5`
- Spring/Autumn: `coal.idealAmount = 1.0`

Note: there is also a duplicate subscription in the rationing loop (lines 180-188) that does the same thing — coal demand is adjusted twice per tick.

### `SettlementComponent` — Tabbed UI (`settlementUI.js`)

Every button goes through `playerActions.js`, both for whether it is enabled and for what it does.

`SettlementComponent` renders the settlement view in three tabs using MUI `Tabs`/`Tab`:

| Tab | Label | Content |
|-----|-------|---------|
| 0 | **Production** | Key stats with `CustomTooltip` descriptions, auto-assign checkbox, all unlocked buildings |
| 1 | **Trading** | Market buy/sell controls; gated behind Roads size > 0 (player settlements only) |
| 2 | **Military** | Army strength, weapon stockpiles, unit conversion |

- Research tab removed — research is now faction-level, accessed via the "Research" button in `GameUI`
- **Sticky settlement header**: in `childRender()`, the header + stats bar + tabs row are wrapped in a single `position: sticky; top: (stickyHeaderHeight || 165); zIndex: 90` block. `stickyHeaderHeight` is passed as a prop from `GameUI` (via `MainUI`), measured from the actual DOM ref on the sticky HUD block, so it always clears the block exactly regardless of warning banner presence.
- Header (always visible): settlement name, leader name (clickable → `setSelected`), terrain, active events
- Stats bar (always visible, part of sticky block): support | happiness | health | generalProductivity
- NPC settlement Trading tab shows a grey "managed by NPC leader" message
- Tab state stored in `this.state.tab` (default 0); clamped to max 2 in `childRender`
- Trading tab: lists `getMarketGoods()` (`playerActions.js`): what you can make, what you have in store, what you chose to buy or sell, and what overflows (questions 54 and 66, decided 2026-12-18). Goods you can't make can only be sold. Without roads (`getBuildingByName(Roads.name).size.currentValue === 0`) it says "Build Roads to unlock trading", and still shows the goods whose overflow is sold or lost (`hasOverflow()`), as overflow is sold also without roads
- All key stat variables in Production tab wrapped in `CustomTooltip` with plain-English descriptions
- Imports `Tab`, `Tabs` from `@mui/material`; `CustomTooltip` from `../utils.js`
- **Military tab**: unit names and weapon stockpile names are title-cased using `.replace(/\b\w/g, c => c.toUpperCase())`. Group labels are also title-cased ("Stone Weapon Soldiers", etc.)

**Production tab — Legitimacy group** includes (in order):
1. `s.localLegitimacy` — the smoothed legitimacy value
2. `s.rebellionSupport` — rebellion pressure this tick: minus the support while that is negative (0 otherwise), with the culture traits
3. `s.rebellionDecay` — minus the support while that is positive (0 otherwise): what the total loses each tick
4. `s.totalRebellionSupport` — cumulated total rebellion support (shown as `CumulatorComponent`)

### Known Issues

4. **`autoManageUnemployed` default false**: the auto-assign checkbox is only shown for player settlements; NPC settlements never auto-assign workers unless `unemployed < 0`
5. **`setLeader()` creates new Variables**: every time a leader changes, new `localLegitimacy`, `support`, `rebellionSupport`, `totalRebellionSupport` Variables are created — old ones are not cleaned up, potentially leaking subscriptions
6. **`removeLeader()`**: creates a new `support` Variable with `startingValue: 0` but does not clean up `localLegitimacy`, `rebellionSupport`, or `totalRebellionSupport`

---

## `building.js` — Buildings

### `Building` (base class)

Props: `name`, `displayName`, `startingSize`, `maxSize`, `buildInputs`, `upgrades`, `flammable`. A building with a limit has it as a static `maxSize` too, which terrains add to (`Terrain.getMaxSize()`). Its build text (`getBuildText()`) says the limit before it is reached ("It can't get larger than size 3"), not only when it is. The buildings of a new settlement and their sizes are `startingBuildings` in `settlement.js`.

- `size`: Variable with min=0, optional max
- `unlocked`: true if `startingSize > 0` or explicitly set
- `upgrades`: array of `BuildingUpgrade` instances
- `currentUpgradeIndex`: tracks which upgrade level is active

Methods:
- `canBuild(resourceStorages)`: checks max size and resource availability: the stock at the end of today, as shown (`ResourceStorage.getAvailableToBuild()`, open question 37)
- `build(resourceStorages)`: pays with `ResourceStorage.payToday()`, increments size. The build and upgrade texts say what is missing compared to that stock, or how much of the cost comes from what is added today
- `demolish()`: decrements size
- `forceNewSize(newSize)`: used by events to change size directly
- `upgrade(resourceStorages, force)` / `downgrade(resourceStorages)`: do nothing if `canUpgrade()` / `canDowngrade()` is false, otherwise delegate to `BuildingUpgrade`. `force` (used by scenarios) ignores research and missing resources
- `getUpgradeText()`, `getDowngradeText()`, `getDemolishText()`: the tooltips of the buttons. They say which goods are destroyed (`getStockDestroyed()`: the stock of what the building makes now, if an upgrade changes that), or no longer fit after demolishing a storage. The `upgrade` and `downgrade` actions write how much was destroyed in the message log (`Game.logMessage()`, no pop-up)

### `ResourceBuilding` (extends `Building`)

Additional props: `outputResource`, `productivityModifiers`, `sizeJobsMultiplier`, `startingProductivity`, `passiveProductionPerSize`, `inputResources`.

Key Variables:
- `productivity`: starts at `startingProductivity` (default 1); receives `generalProductivityModifier` from settlement. **Always has a `roundTo(3dp)` modifier at priority 200** — added in `ResourceBuilding` constructor to reduce subscriber cascade frequency (optimisation).
- `totalJobs` = `startingJobs + sizeJobsMultiplier × size`
- `filledJobs`: clamped 0..totalJobs; subscriber reduces to max if size shrinks
- `emptyJobs` = totalJobs - filledJobs
- `workerProduction` = `outputResource.productionRatio × filledJobs × productivity`
- `theoreticalProduction` = workerProduction + passiveProduction (if any)
- `totalProduction` = theoreticalProduction × minPropDemandSatisfied
- `efficiency`: starts at 1; the input resources needed are divided by it, so it changes what the building uses but not what it makes. Modified by `SpecificBuildingEfficiencyBonus` ("Using the shavings" research)

Input resource demand system:
- `inputDemands[i]`: how much the building wants of input i = multiplier × theoreticalProduction / efficiency
- `resourceUser`: its place in the allocation of the settlement (`allocation.js`). `resourceUser.needs[i].proportion` is how much of input i there is for it
- `minPropDemandSatisfied` = the lowest of those. Limits the production, and how much is taken of every input
- `connectToStorages()` replaces that place after an upgrade or downgrade. The order in which buildings are added or upgraded makes no difference

`getIdealisedPrice(localPriceModifiers)`:
- `outputProductionRatio = localPriceModifier / outputResource.productionRatio`
- `inputCost = sum(inputMultiplier × inputResource.defaultBuilding.getIdealisedPrice(...))`
- Returns `outputProductionRatio + inputCost`
`getLocalPriceFactors(localPriceModifiers)`: the price factor Variables of the output and, recursively, the inputs, each once.

`changeOutputResource(newResource, destroyOld)`:
- Removes supply from old resource storage, adds to new
- If `destroyOld`, calls `oneOffDemand` to zero out old resource

`changeInputResources(newInputResources)`: makes new `inputDemands`, and calls `connectToStorages()`

`getInputsPerWorker(upgrade)` / `getInputsText(upgrade)`: what one worker needs of each input a day, at today's productivity (multiplier × production ratio × productivity / efficiency, the same as "Need ... per worker" in the tooltip of a working building); with an upgrade, after it. The build text, the upgrade text (if the upgrade changes the inputs) and the research that unlocks the building or upgrade (`UnlockBuildingBonus.getInputsText(settlement)`, in `Research.getEffectList()` for the faction's first settlement) say it: "Each worker needs 0.3 food and 0.3 beer a day (at today's productivity, 1.02)". Open question 44: testers didn't know that the tavern and brewery need food

### `BuildingUpgrade`

- `canUpgrade(resourceStorages, building)`: checks `unlocked`, not already upgraded, and resource costs (per size unit). So an upgrade at size 0 is free, which is intended: every size built after it costs the upgraded price. `upgradeText()` then says "Free at size 0 (each size costs ...)" instead of "Need 0 ..."
- `upgrade(resourceStorages, building)`: deducts resources, activates all `changes`, saves the old `buildInputs` and `displayName`
- `downgrade(resourceStorages, building)`: deactivates all `changes`, restores the old `buildInputs` and `displayName`

### `BuildingUpgradeChange` subclasses

- `NewOutputResource`: saves old resource, calls `changeOutputResource` on activate/deactivate
- `NewInputResources`: saves old resources, calls `changeInputResources` on activate/deactivate

### Concrete Buildings

| Building | Output | sizeJobsMultiplier | Build Cost | Notes |
|----------|--------|-------------------|------------|-------|
| `Storage` | — | — | 25 labour, 50 wood | Not a ResourceBuilding |
| `Farm` | food | 5 | 5 labour, 5 wood | flammable |
| `HuntingCabin` | food | 3 | 20 labour, 25 wood | maxSize=3, productivity=1.45, flammable |
| `Housing` | mudHuts | 0 | 30 labour | passive 10/size, flammable; upgrades to woodenHuts, brickHouses |
| `LumberjacksHut` | wood | 3 | 25 labour, 40 wood | flammable |
| `CharcoalKiln` | coal | 3 | 20 labour, 30 wood | input: 0.3 wood/unit |
| `Brewery` | beer | 3 | 35 labour, 50 wood | input: 0.2 food/unit, flammable |
| `Apothecary` | medicinalHerbs | 2 | 15 labour, 25 wood | flammable |
| `Library` | research | 2 | 50 labour, 35 wood | flammable |
| `ConstructionSite` | labourTime | 5 | 5 labour, 5 wood | |
| `Church` | religion | 1 | 100 labour, 75 stone | flammable |
| `Tavern` | entertainment | 2 | 50 labour, 50 wood | inputs: 0.1 food + 0.1 beer/unit, flammable |
| `Roads` | dirtPathAccess | 0 | 20 labour | passive 20/size; upgrades to gravelPath, brickRoads |
| `Quarry` | stone | 3 | 100 labour, 50 wood | |
| `Stonecutters` | stoneBricks | 3 | 25 labour, 25 wood | inputs: 2 stone + 2 wood/unit |
| `IronMine` | iron | 3 | 130 labour, 50 wood | |
| `BogIronPit` | iron | 4 | 40 labour, 20 wood | maxSize=2, productivity=1.35; terrain-only |
| `CoalMine` | coal | 3 | 100 labour, 50 wood | maxSize=4, productivity=1.35 |
| `CoalPit` | coal | 4 | 30 labour, 20 wood | maxSize=2, productivity=1.65; terrain-only |
| `PeatBog` | coal | 3 | 30 labour | maxSize=2; terrain-only |
| `Toolmaker` | stoneTools | 2 | 25 labour, 25 wood, 20 stone | inputs: 0.05 stone + 0.05 wood; upgrades to ironTools, steelTools |
| `Bowyer` | bows | 2 | 25 labour, 25 wood, 5 stone | input: 0.2 wood/unit |
| `WeaponMaker` | stoneWeaponry | 2 | 25 labour, 25 wood, 20 stone | inputs: 0.2 stone + 0.15 wood; upgrades to ironWeaponry, steelWeaponry |

### `BuildingComponent`

- Subscribes to `size`, `filledJobs`, `totalJobs`, `totalProduction` (for ResourceBuildings)
- Shows building name with filled/total jobs or passive production or size
- Tooltip shows output resource, production per worker, input requirements, alerts. The production in it is called just "production" (`{ variable, label }` item of `CustomTooltip`), not "Wooden Huts' Wooden Huts production" (open question 75); elsewhere, where the building isn't said, the Variable keeps its full name
- Buttons: +/- workers (ResourceBuilding only), Build, Demolish, Upgrade, Downgrade
- No buttons for non-player settlements (`isPlayerOwned` prop). Use the `disabled` prop to disable a button: `variant="disabled"` only changes how it looks
- **Own production and stock change** (open question 52, both on the row, labelled): `SettlementComponent` passes `outputStorage` prop (the `ResourceStorage` for the building's output resource) to `BuildingComponent`. A building with workers first shows its own production, "Production: 12.3" (`totalProduction`). Testers read the stock's change as the building's output, as the farm and the hunting cabin both showed "-17.1". `childRender()` reads `outputStorage.cumulates` to decide how to show the stock:
  - **Accumulating resources** (`cumulates: true`): shows `CumulatorComponent` in `deltaOnly` mode with a `deltaLabel` of `"{icon} {good} stock, daily change: "` — e.g. `🌾 food stock, daily change: +2.4`. Green for positive, red for negative.
  - **Flow/non-accumulating resources** (`cumulates: false`, e.g. housing, roads, religion, entertainment, tools): shows `"{icon} {good} excess: "` label (styled span) followed by `VariableComponent` for the excess value. Both the label and value are colored green if > 0 (surplus), red if = 0 (none).

### Known Issues

1. ~~**`Building.canBuild()`** uses `baseValue`~~: it now uses the stock at the end of today, which the screen shows (open question 37)
2. **`ResourceBuilding.filledJobs` subscriber**: reduces `filledJobs` to `max` when size shrinks, but this fires synchronously during size change which may cause re-entrancy issues
3. **`BuildingComponent` tooltip**: `extraVars` includes `outputPerWorker` calculation that divides by `filledJobs.currentValue` — will be `NaN` or `Infinity` when `filledJobs = 0`

---

## `resource.js` — Resources

### `Resource`

Props: `name`, `storageMultiplier`, `productionRatio`, `description`, `cumulates` (default true), `startingAmount`, `defaultBuilding`.

- `storageMultiplier`: storage capacity per storage building size unit (null = no storage limit / flow resource)
- `productionRatio`: units produced per worker per tick (used in `workerProduction`)
- `cumulates`: if false, resource is a flow (recalculated each tick, not accumulated)
- `defaultBuilding`: set by `default_buildings.js` for price calculation

### `ResourceStorage`

Props: `resource`, `size` (Variable), `gameClock`.

Key Variables:
- `totalStorage` = `storageMultiplier × size`
- `supply`: `VariableModifier` (addition) — sum of the `totalProduction` of buildings, and of `outsideSupplies` (purchases)
- `demands`: the needs of everyone who uses it, in the order in which they get it
- `allocator`: the `ResourceAllocator` that all storages of a settlement share
- `demand`: `VariableModifier` (subtraction) — sum of all demand amounts
- `change` = supply - demand (prospective change, not applied directly)
- `amount`: `Cumulator` (if cumulates) or `Variable` (if not); min=0, max=totalStorage (if storageMultiplier set)
- `expectedExcess`: reactive `Variable` — `max(0, baseValue + supply - demand - totalStorage)`. Updated immediately whenever `amount`, `supply`, `demand`, or `totalStorage` changes (via subscriptions). `Market` sells it, up to the trade limit.
- `overflowLost`: the part of `expectedExcess` that can't be sold. Made by `Market`; `null` for what can't be traded

At a tick (`ResourceAllocator` in `allocation.js`, one per settlement, order in `bankingOrder`): the population is banked and its new demand shared out → sharing stops → every storage banks what was shown → the treasury banks what was sold → everything else of that tick (events, trade agreements, happiness and health, ...) → all storages share out again, and `expectedExcess` is updated. So what is banked is exactly what was shown during the day, apart from newcomers. Anything that changes a price or a stock at a tick belongs in the default priority 0.

### Who gets how much (`allocation.js`)

All resources of a settlement are shared out together, in **rounds**:
1. Buildings, producers before consumers: first those that need nothing (farm, mines), then those that need their products (brewery, kiln, stonecutters, bowyer, stone tools), then those that need *their* products (tavern, iron and steel smiths). `groupIntoRounds()` works this out from inputs and outputs, so it needs no list. What a round makes can be used by the next one on the same day.
2. Citizens (`usePriority.citizens`). 3. The market.

Within a round everyone gets **the same proportion** of what they want (decided 2026-12-17), so the order of adding, hiring, upgrading or clicking doesn't matter. Imagine the proportion of all rising from 0 to 100%. When a resource runs out, everyone who needs it stops there; what they no longer use of other inputs is for the rest, who go on.

`shareOut(available, rounds)` is a pure function of plain numbers. `ResourceAllocator.update()` reads its inputs from Variables and writes the result to the `proportion` of each need; what is taken, made, eaten and sold follows from that through modifiers. The proportion itself can't be a sum of modifiers, as it depends on all users and all resources at once. Its explanation links to two totals that are: `available` (stock + supplies + what earlier rounds made - what they took) and `wanted` (the needs of the whole round). So every shortage can be traced in tooltips: stock → kiln demand → proportion → wood left for the kiln / wood wanted at the same time → everyone who uses it. **Keep that up when changing this.**

**The loop**: tools → productivity → production → tools, all on the same day. So after writing the results, `update()` looks if its inputs changed, and repeats until they don't (normally 1-5 passes). Some loops never settle: near starvation the population can flip between 40 and 41, which changes the rations, and so the population. After 10 passes it therefore plans for the worst it has seen (most needed, least made), and stops after 20. So nothing is used that isn't there, what is spared stays in stock, and the next day starts afresh. The alternative, using yesterday's productivity, would make everything that the player changes react a day late.

`update()` runs after any change of a stock, an outside supply, a need or a possible production. It does nothing while it is already running (it will notice by itself) or while everything is being banked. If a user is added or removed while it runs, it makes the rounds again before the next pass (this used to throw).

### `addDemand(name, amount, priority)` / `removeDemand(amount)`

For a user of one resource (citizens, market). `amount` is a Variable. Returns the need, with the Variables `proportion`, `available`, `wanted` and `taken`. Buildings use `allocator.addUser()` instead, as they need all inputs together. `updateDemands()` shares out everything again; only needed after changing a stock in a way that doesn't change `amount.currentValue`.

### `oneOffDemand(amount, explanation)`

Immediately reduces `amount.baseValue` by `amount`. Used for building costs and research costs. Only works for cumulating resources.

### Paying for building: `getAvailableToBuild()` and `payToday(amount, explanation)`

Building, upgrading and arming soldiers may use the stock at the end of today (`amount.currentValue`, what the screen shows), as long as that doesn't go below 0 (decided 2026-12-18, open question 37; testers saw "Wood 56, cost 50" refused). `payToday()` takes what it can from the stock at the start of the day (`oneOffDemand`), and adds the rest to `owedToday`. That is part of the storage's `demand`, so the stock on screen shows it, and it is taken off `stockAndOutsideSupply()`, so the allocator sees a negative amount: `shareOut()` pays it first from what the producers make, before any later round uses it. `startOfDay` (for the market's room to buy) is the stock less what is owed. At the tick, after the storages have banked, `owedToday` goes back to 0.

If what is added today becomes less after building (fewer lumberjacks), the part of the debt that it no longer covers is not lost: just before the storages bank, `unpaidAtTheEnd` is how far the stock would go below 0, and after banking `owedToday` becomes that ("not paid yesterday: 3", in the tooltip of the stock's demand). The next day it is paid first, from the stock and then from what is added, until it is paid. So building never comes for free.

### `oneOffSupply(amount, explanation)`

The opposite: adds goods at once to `amount.baseValue`. What doesn't fit in the storage is lost.

### `deliver(amount, explanation)`

Goods from a trade agreement, weapons of disarmed soldiers and weapons recovered after a battle (decided 2026-12-17). What fits goes into the stock. The rest is an outside supply until the next tick: it can be used that day, and what is left is overflow like any other (decided 2026-12-17). So the tooltips of the stock, the overflow and the treasury all show it. Returns how much didn't fit.

### `addSupply(supplyVariable)` / `removeSupply(supplyVariable)`

A supply that isn't made by a building, like purchases. `allocator.addUser()` adds the products of buildings.

### Military Unit Resources
10 unit resources in `Resources`: `stoneSpears`, `ironSpears`, `ironSwords`, `steelSpears`, `steelShortSwords`, `steelLongSwords`, `shortbowmen`, `warbowmen`, `longbowmen`. All have `cumulates: true`.

**Note on bow unit naming**: The JS object keys in `Resources` remain `shortbowmen`, `warbowmen`, `longbowmen` (unchanged), but their `.name` string properties (used for display and all lookup tables) are `"short bows"`, `"war bows"`, `"long bows"`. All lookup tables in `MilitaryUnits` use the `.name` string.

`ironWeaponry.startingAmount = 5` (player starts with 5 iron weapons).

Every settlement starts with one day of food and coal: the full ration for everyone (`Settlement.stockFirstDay()`). The `startingResources` of a scenario replace it.

### `MilitaryUnits` class (`military.js`)

All military unit data lives in `MilitaryUnits` as static class members. Import from `./military.js`.

- `MilitaryUnits.attackValues` — `{ 'stone spears': 0.6, ..., 'long bows': 4.0 }` — attack value per unit type, keyed by resource `.name`
- `MilitaryUnits.weaponCosts` — `{ 'stone spears': { resourceName: 'stoneWeaponry', amount: 1 }, ... }` — weapon resource cost per unit
- `MilitaryUnits.meleeUnitNames` — ordered array of melee unit `.name` strings
- `MilitaryUnits.bowUnitNames` — `['short bows', 'war bows', 'long bows']`
- `MilitaryUnits.allUnitNames` — all melee + bow names combined

**Do not add military unit data back to `resource.js`** — that file is for resource storage mechanics only. `military.js` is the single source of truth for unit stats.

### `Resources` Constants

25 resource types:

**Food/Survival**: `food` (×450 storage), `coal` (×200)

**Housing** (flow, no storage): `mudHuts`, `woodenHuts`, `brickHouses`

**Happiness** (flow): `beer` (×450), `religion` (no storage), `entertainment` (no storage)

**Health**: `medicinalHerbs` (×200)

**Infrastructure** (flow): `labourTime` (×0 storage, starts 1000), `research` (no storage, starts 1000), `dirtPathAccess`, `gravelPathAccess`, `brickRoadAccess`

**Materials**: `wood` (×200, starts 100), `stone` (×150, starts 100), `stoneBricks` (×200, starts 100), `iron` (×200, starts 100)

**Tools** (flow): `stoneTools` (×200), `ironTools` (×200), `steelTools` (×200)

**Military**: `stoneWeaponry` (×50), `bows` (×50), `ironWeaponry` (×50), `steelWeaponry` (×50)

### `Resource.icon`

- Each `Resource` instance now carries an `icon` string property (emoji) set via the `icon` prop in the `Resources` object.
- All UI components (`ResourceStorageComponent`, `RationingComponent`, `MarketResourceComponent`, `BuildingComponent`) read `resource.icon` directly — there is no longer a separate `RESOURCE_ICONS` dictionary.
- `RationingComponent` receives the `Resource` object as a `resource` prop (passed from `SettlementComponent`) so it can access `resource.icon` without string-parsing the variable name.
- To add or change a resource icon, update the `icon` field on the relevant entry in the `Resources` object in `resource.js`.

### `BUILDING_ICONS` (in `BuildingComponent.childRender()`)

- Local constant inside `BuildingComponent.childRender()` in `building.js`
- Keyed by `titleCase(building.displayName)` — note `titleCase` only uppercases the first character, so multi-word names must match exactly as they appear after `titleCase` is applied
- Covers all buildings including upgrade display names (e.g. `'Wooden Huts'`, `'Brick Houses'`, `'Gravel Paths'`, `'Brick Roads'`, `'Military Blacksmith (Iron)'`, `'Military Blacksmith (Steel)'`, `'Blacksmith (Iron)'`, `'Blacksmith (Steel)'`)
- Roads base display name is `'Dirt Paths'` (set in `Roads` constructor via `displayName` prop), not `'Roads'`
- `Stonecutters` static name is `"stonecutter's workshop"` → `titleCase` → `"Stonecutter's workshop"`

### `ResourceStorageComponent`

- Which stocks the Production tab (and the command line's `status`) shows: `isStockShown()` in `playerActions.js`: there is some, the settlement can make it, has held some before (`ResourceStorage.heldOnce`, a plain flag set when the stock is above 0; after a scenario it is what the settlement starts with), or buys or sells it on the market. Open question 72: after a raid the starting stone and bricks disappeared, while bows that could be made showed 0

- Subscribes to `resourceStorage.amount`
- Cumulating resources: shows `CumulatorComponent` (with expected change), and `overflowLost` in red if anything is lost
- Flow resources: shows `VariableComponent` with "Excess" prefix, **colored green if excess > 0 (surplus), red if = 0 (none produced/no excess)**
- Tooltip shows resource description
- Prefixes resource name with emoji icon from `RESOURCE_ICONS`

### Known Issues

1. ~~**`updateDemands` called on every supply/demand change**~~: one pass now handles all resources
2. **`labourTime` has `storageMultiplier: 0`**: that works the same as `null`, so labour time accumulates without a limit. Its `totalStorage` is 0, but isn't used
3. **`research` has `storageMultiplier: null`**: no max storage, so research accumulates indefinitely — this is intentional

### Catalogue of quirks

Checked 2026-12-17. Each has a test in `resource_quirks.test.js`, in the group with the same number, with exact numbers. A fixed bug keeps its number, and its test now says how it should work. After fixing one, its `knownBug` test says so: make it a normal `test` and delete the "today" test.

**1. ~~Bugs~~, all fixed by banking every storage before sharing out again**
1. The output of the day on which an input runs out is lost, for every building whose output comes after its input in `Resources`: all except the charcoal kiln. The input is gone.
2. If the first of two inputs (by that order) runs out, it is used up, but the second isn't and nothing is made.
3. The treasury banks after the storages have shared out again, so it gets the market income of the next day. Selling out 14 iron pays for tomorrow's 4. Needs the treasury to bank along with the storages.
4. On day 1 happiness and health jump, so food running out lowers what the later storages bank that same day.

**2. ~~Bugs~~, all fixed by one allocation pass per settlement**
1. Tavern and brewery both need food, and the tavern needs beer. With little food the calculation went round in circles, and both ran short with food left over.
2. The result depended on the last click, and beer could come from nothing.
3. If using a resource changes its own supply (tools → productivity → production), used and available differed slightly.

**3. Other bugs**
1. ~~`expectedExcess` isn't updated when a storage fills up at a tick.~~ Fixed, together with 1.3.
2. ~~Demolishing a full storage building sells the same goods again every day, forever.~~ Fixed: once, up to the trade limit.
3. ~~Setting `amount` directly (the starting resources of a scenario do) doesn't share out the new stock.~~ Fixed: the allocator listens to it.
4. ~~After an upgrade or downgrade the "Insufficient input" alert only updates when the number of workers changes.~~ Fixed.
5. ~~An upgrade or downgrade moves a building to the end of the queue for its inputs.~~ Fixed: there is no queue, see "Who gets how much".
6. ~~Changes below 0.002% of a stock are lost at the tick.~~ Fixed: a stock has `minRelativeChange: 0`.
7. ~~After building or researching something, the tooltip of the stock says "Turn start + undefined".~~ Fixed.

**4. Unclear, ask the developer**
1. The population is banked before the food, so someone who arrives overnight already ate the day before.
2. ~~A trade delivery that doesn't fit is lost.~~ Decided: it is sold like other overflow, see `deliver()`. So are weapons of disarmed soldiers, and weapons recovered after a battle (decided 2026-12-17).
3. ~~Overflow is sold without the trade limit.~~ Decided: it shares the limit of normal sales, and the rest is lost. Still sold when bankrupt.
4. ~~Buying into a full storage buys high and sells low, every day.~~ Fixed: only what fits is bought, see `market.js`.
5. ~~Buying isn't limited by the treasury, only stopped the day after it is below 0.~~ Decided (questions 35 and 58): you can't spend past 0. Purchases stop at the gold in the treasury plus today's income from sales and overflow (`Faction.shareOfPurchasesPaid`); the rest of what you chose waits.
6. With exactly 0 gold a faction stays bankrupt if it was, and solvent if it was.
7. ~~"Sell" while bankrupt can leave you buying and selling the same resource afterwards.~~ Fixed: Buy and Sell look at the amounts that you chose, not at the 0 of being bankrupt. Buying more is refused while bankrupt (`playerActions.js`), buying less and selling are not.
8. An upgrade destroys the stock of old goods, except what is used that day. The Upgrade button says so, and the message log says how much afterwards (`Building.getStockDestroyed()`). For weapons (the military blacksmith) it also says that they are kept by arming citizens with them first, as soldiers keep their weapons (question 61, not an exploit).
9. A downgrade is free, gives nothing back and destroys the new goods. The Downgrade button says so (`getDowngradeText()`), and the message log says how much.
10. ~~Demands of equal priority are served in the order of adding, not shared.~~ Decided: shared, everyone gets the same proportion.
11. `adjustJobs()` prefers buildings without input over those with input.
12. ~~Housing and other flow resources can be offered in a trade agreement, which then always fails.~~ Decided: they can't be offered or requested (`getTradeGoods()` in `playerActions.js`). Nor can labour time (`Resource.canBeTransported` is false), decided 2026-12-17. Research can.
13. `oneOffSupply()` of a flow resource shows as excess forever, but can't be used. Nothing does this now.
14. `setNewFilledJobs()` can give more jobs than there are people, until `adjustJobs()` runs.
15. Fractions of workers work.

**5. Probably intended**
1. A demand of 0 counts as 0% satisfied. So `minPropDemandSatisfied` is 0 for a building with inputs but without workers. Alerts and `adjustJobs()` depend on this.
2. A change just before the tick counts for the whole day.
3. Building and upgrading may use the stock at the end of today, which the screen shows, as long as that doesn't go below 0 (decided, open question 37). So a cost can be paid from what is made or bought today: what the stock at the start of the day can't pay is `ResourceStorage.owedToday`, paid from what is added today before anyone else uses it (see "Paying for building" below). Either way, the cost goes before all other use. Where the stock at the start of the day was enough but today's use leaves less than the cost, building is now refused.
4. A storage that shrinks below its contents keeps them until the tick, and they can still be used. Size 0 stores nothing, but production can be used the same day.
5. Buildings keep using inputs when the output storage is full (the output is sold).
6. Buildings go before citizens, and those before the market. A shortage of food is spread equally. The market saves nothing for tomorrow.
7. Trade is per inhabitant, up to `marketAmountFactor`. What is bought or made today can be used today.
8. Everyone uses one tool of each kind per day, also if they already have better ones.
9. Coal use follows the season from its first day.
10. Demolishing sends workers away, and rebuilding doesn't bring them back. Housing ignores productivity.

---

## `rationing.js` — Rationing System

### `getBasePopDemands()`

Returns a dict of demand objects, one per consumable resource. Each demand has:
- `resource`: the `Resource` object
- `idealAmount`: Variable (units per person per tick at full rations)
- `effects`: array of effect descriptors
- `alwaysFullRations`: if true, excluded from the rationing UI (always demands full amount)

Resources with `alwaysFullRations`: mudHuts, woodenHuts, brickHouses, religion, entertainment, dirtPathAccess, gravelPathAccess, brickRoadAccess, stoneTools, ironTools, steelTools.

Resources the player can ration: food, coal, beer, medicinalHerbs.

**Tools don't stack** (question 81, decided 2026-12-19): the productivity effects of stone, iron and steel tools have `bestOf: "tools"`. `applyRationingModifiers(..., bestOf)` puts them in one Variable per settlement, "Productivity from tools (only the best kind counts)", with a `max` modifier for each kind, and only that one is added to general productivity. So the toolmaker's upgrade replaces stone tools with iron tools instead of adding to them, and on the day of the upgrade (when the stone tools used that day are kept) they no longer count twice (play test round 3: 1.62 that day, 1.48 the next). Roads don't stack either (question 88): the productivity effects of dirt, gravel and brick road access have `bestOf: "roads"`, "Productivity from roads (only the best kind counts)". Their trade factor effects still add up: only productivity was decided.

### Effect Descriptor Formats

Three formats for `effects` entries:

**Additive with coefficient and exponent**:
```js
{ type: addition, on: "happiness"|"health"|"productivity"|"tradeFactor",
  coefficient: Variable, exponent: Variable, offsetProportion?: number }
```
Result: `(offsetProportion + (rationAchieved/idealAmount)^exponent) × coefficient`

**Multiplicative with offset and exponent**:
```js
{ type: multiplication, on: "happiness"|"health",
  offset: number, exponent: Variable }
```
Result: `offset + (rationAchieved/idealAmount)^exponent × (1 - offset)`

**Multiplicative with S-curve (invLogit)**:
```js
{ type: multiplication, on: "happiness"|"health",
  offset: number, midpoint: Variable, speed: number }
```
Result: `offset + invLogit(rationAchieved/idealAmount, midpoint, speed) × (1 - offset)`

### `applyRationingModifiers(rationAchieved, demand, health, happiness, productivity, tradeFactor)`

For each effect in `demand.effects`, creates a Variable with the appropriate modifier chain and adds it to the target Variable (`health`, `happiness`, `productivity`, or `tradeFactor`).

### Resource Effects Summary

| Resource | Effect on Happiness | Effect on Health | Effect on Productivity |
|----------|--------------------|-----------------|-----------------------|
| food | +additive (coeff=0.2, exp=1.25) | +additive (coeff=0.2, exp=2, offset=-0.35) + ×S-curve (offset=0.05, mid=0.3, speed=3) | — |
| coal | +additive (coeff=0.25, exp=1.25) + ×exp (offset=0.5, exp=0.5) | +additive (coeff=0.2, exp=2, offset=-0.35) + ×S-curve (offset=0.3, mid=0.25, speed=2.5) | — |
| beer | +additive (coeff=0.2, exp=0.5) | -additive (coeff=-0.12, exp=1.5) | — |
| medicinalHerbs | — | +additive (coeff=0.25, exp=1.35) | — |
| woodenHuts | +additive (coeff=0.15, exp=1.5) | — | — |
| brickHouses | +additive (coeff=0.25, exp=1.5) | — | — |
| religion | +additive (coeff=0.15, exp=0.8) | — | — |
| entertainment | +additive (coeff=0.1, exp=0.65) | — | — |
| dirtPathAccess | — | — | +additive (coeff=0.05, exp=0.75) + tradeFactor +additive (coeff=0.2, exp=0.4) |
| gravelPathAccess | — | — | +additive (coeff=0.13, exp=0.75) + tradeFactor +additive (coeff=0.35, exp=0.4) |
| brickRoadAccess | — | — | +additive (coeff=0.2, exp=0.75) + tradeFactor +additive (coeff=0.5, exp=0.4) |
| stoneTools | — | — | +additive (coeff=0.15, exp=0.8) |
| ironTools | — | — | +additive (coeff=0.25, exp=0.8) |
| steelTools | — | — | +additive (coeff=0.35, exp=0.8) |

### `RationingComponent`

Shows `idealRation`, `demandedRation`, `recievedRation` (note: misspelled) with +/- buttons, disabled at a ration of 1 and 0.
Amount per click: 0.01, Ctrl=0.05, Shift=0.10. `Settlement.addToDesiredRation()` rounds the new ration to 0.01, so that steps add up to exactly 1.

### Known Issues

1. **`recievedRation`** is misspelled throughout (should be `receivedRation`)
2. **`getBasePopDemands()` must be called per settlement**: it creates new Variable instances each call. If called once and shared, all settlements would share the same `idealAmount` Variables — the function comment correctly notes this

---

## `research.js` — Research Tree

### `Research`

Props: `name`, `researchCost`, `researchBonuses`.
- `researched`: boolean flag (not a Variable)
- `getEffectList(settlements)`: the effect texts for the tooltip. Until it is researched, an effect that would do nothing in all the given settlements (those of the faction) says why, e.g. "(does nothing: Village 1 can't have a coal pit)". The reason comes from `SettlementBonus.whyUseless(settlement)`: the building is not there, or is already unlocked

### `createResearchTree()`

Returns object with 12 research categories, each an ordered array of `Research` objects. Must research earlier items in a category before later ones (enforced by `Faction.canResearch()`).

### Research Categories & Costs

| Category | Items | Costs |
|----------|-------|-------|
| agriculture | Larger Plough, Selective Breeding, Heavy Plough, Better Irrigation, 3 Field Rotation | 100, 200, 200, 450, 700 |
| housing | Wooden Huts, Brick Houses | 75, 250 |
| woodcutting | Larger Axes, Better Axes, Saws, Advanced Saws | 100, 200, 350, 350 |
| charcoal | Larger Kilns, Using the Shavings | 100, 200 |
| brewing | Brewing (unlock), Ageing, Improved Barrels | 35, 150, 300 |
| services | Tavern (unlock), Church Architecture (unlock) | 100, 200 |
| health | Apothecary (unlock) | 35 |
| roads | Gravel Paths, Brick Roads | 150, 350 |
| mining | Quarrying, Stonecutting, Surface Mining, Deep Mining, Deeper Mining, Deepest Mining | 50, 100, 150, 200, 400, 600 |
| tools | Stone Tools (unlock), Iron Tools, Steel Tools | 100, 350, 500 |
| military | Stone Weaponry, Bowyery and Fletching, Iron Weaponry, Steel Weaponry | 30, 100, 300, 500 |
| productivity | Basic Administration, Productivity Incentives, Record Keeping | 150, 400, 500 |

### Known Issues

1. ~~**"Bowyery and Fletching"** unlocks `WeaponMaker` again~~ — fixed in code.
2. **Research is not saved/loaded** (save/load as a whole does not work and is not needed yet): `researched` is a plain boolean on the `Research` instance; `Research` is not in `CLASS_MAP` in `save_load.js` — research progress will be lost on save/load

---

## `terrain.js` — Terrain Types

### `Terrain` (base class)

Props: `name`, `bonuses`. Calls `bonus.setOrigin("terrain {name}")` on all bonuses.

### Terrain Types

**`NoTerrain`**: no bonuses. Used for testing.

**`Farmlands`**:
- Adds `CoalPit` (size 0, locked)
- Farm productivity ×1.05
- Apothecary productivity ×0.9
- LumberjacksHut productivity ×0.85

**`Woodlands`**:
- Farm productivity ×0.85
- ConstructionSite productivity ×0.85
- HuntingCabin productivity ×1.2, max size +3
- Apothecary productivity ×1.25
- LumberjacksHut productivity ×1.2

**`Marshlands`**:
- Adds `BogIronPit` (size 0, locked)
- Adds `PeatBog` (size 2, unlocked)
- CoalMine max size +3
- Farm productivity ×0.95
- ConstructionSite productivity ×0.8
- Apothecary productivity ×1.2

**`Mountains`**:
- Adds `CoalMine` (size 1, unlocked), with the id `Mountains.coalMineId`, as every settlement already has a coal mine. It is called "Mountain coal mine" on the screen
- CoalMine max size +5
- Farm productivity ×0.9
- ConstructionSite productivity ×0.85
- Apothecary productivity ×1.2
- IronMine productivity ×1.35
- CoalMine productivity ×1.35

### `TerrainComponent`

Simple tooltip showing effect list, clicking sets Logger inspect to terrain object.

### Known Issues

- "Surface Mining" does nothing in the Woodlands and Mountains, which don't have a bog iron pit or coal pit, but is needed for "Deep Mining". Decided: it stays, and its tooltip says that it does nothing there.
- In the Mountains there are two coal mines, the one that every settlement has (size 0, locked until "Deep Mining") and the terrain's (size 1). Both can grow to 9, and effects on coal mines are on both. Decided: both stay. Each has its own `id` (see Building Management). On the screen the terrain's is called "Mountain coal mine" (open question 33).

---

## `default_buildings.js` — Price Reference Buildings

Creates dummy building instances (size 0, dummy resource storages, dummy timer) for use in price calculation only. These are never added to any settlement.

`DefaultBuildings` array is used by `Settlement` to calculate `idealPrices` and by `ResourceBuilding.getIdealisedPrice()` for recursive input cost calculation.

After construction, sets `resource.defaultBuilding` for each resource that has a matching building.

### Known Issues

*(none)*

---

## Unit Tests

Tests are in `settlement/settlement.test.js` (66 tests). Run from `dark_ages/`:

```sh
PATH="/home/vincent/.nvm/versions/node/v20.10.0/bin:$PATH" npm test -- --testPathPattern="settlement/settlement" --watchAll=false --no-coverage
```

All tests use `new Game(scenario)` as the entry point to get a fully-wired `Settlement`. Two test-only scenarios are defined at the top of the test file:
- `SETTLEMENT_TEST_SCENARIO` — pre-built settlement with workers and army (for adjustJobs/army tests)
- `AUTO_SELL_TEST_SCENARIO` — minimal settlement with `NoTerrain`, only `Storage` buildings (size 2), and all production/consumption buildings zeroed out. Gives a clean baseline with no background supply or demand for wood, so `expectedExcess = 0` and `autoSellIncome = 0` at start.

**Do not use playtesting scenarios (`banditRaid`, `testScenario`) in unit tests** — those are for manual playtesting and their configuration may change.

### Coverage

| Suite | What is tested |
|-------|---------------|
| `ResourceStorage — supply and demand` | `addSupply`/`removeSupply` direction, `addDemand` return values, `updateDemands` full/partial/priority fulfillment, `oneOffDemand` deduction and floor |
| `Building — canBuild / build / demolish` | `canBuild` false at max size, false when resources insufficient, `build` increments size and deducts resources, `demolish` decrements size, `forceNewSize` |
| `ResourceBuilding — production` | `workerProduction` increases with jobs, 0 when no workers, `filledJobs` clamped by `totalJobs`, `productivity > 0` |
| `Settlement — adjustJobs` | `unemployed=0` after `SETTLEMENT_TEST_SCENARIO`, total assigned ≤ population |
| `Settlement — deaths and jobs` | the unemployed die first, then every building loses workers in proportion, and the message log says which (question 62) |
| `Settlement — generalProductivity` | between 0 and 2, has modifiers |
| `Settlement — happiness and health` | between 0 and 1, `trendingChange` defined |
| `Settlement — rebellion system` | `rebellionSupport` = max(-support, 0) and `rebellionDecay` = min(-support, 0), positive support brings the total down at the same rate, the Byzantine and Germanic traits multiply only the rise, the total never goes below 0, `rebel()` replaces leader, new leader has culture/religion/name, `rebellionOngoing=false` |
| `Settlement — setLeader` | creates new `rebellionSupport`, wires `localLegitimacy` |
| `Settlement — population` | positive integer, `populationSizeChange` is Variable, close to 1 at start |
| `Settlement — army system` | `armyStrength=0` with no soldiers, increases with `SETTLEMENT_TEST_SCENARIO`, `armSoldiers`/`disarmSoldiers` inverse |
| `Settlement — activateBonus` | `GeneralProductivityBonus` increases `generalProductivity`, `deactivateBonus` restores it |
| `Settlement — tradeFactor` | is a Variable, is non-negative |
| `Settlement — resource storages` | all have `amount`, food/wood/stone starting amounts |
| `Settlement — support and legitimacy` | `support` is numeric, `localLegitimacy` reflects leader, support formula |
| `Settlement — construction produces no WARN/ERROR logs` | default and easy scenarios |
| `Settlement — auto-sell excess goods` | structure: `autoSellIncome`/`totalAutoSellIncome`/`expectedExcess` exist and start at 0; **reactivity** (tight tests): `expectedExcess` and `autoSellIncome` update immediately (no tick) when supply is added to full storage, return to 0 when supply removed; price: uses `marketSellPrice` not buy price; architecture: no `addToTreasury` call; regression: `Cumulator.aggregate()` produces non-zero `excessAmount` end-to-end |

### Resource system tests

`resource.test.js`, `production.test.js` and `resource_flow.test.js` say how it should work, and must keep passing after a rework. `resource_quirks.test.js` says what it does today, and parts of it must change. The helpers in `resourceTestHelpers.js` know some internals: `watchBanking()` wraps `amount.aggregate()`, and `inputsTaken()` / `readLedger()` read `minPropDemandSatisfied` and `storage.demands`. If those change, adapt the helpers, not the tests.

In a git worktree below `.claude/` Jest finds no tests on Windows; add `--testMatch "**/*.test.js"`.

### Notes on test design

- **`addSupply`/`removeSupply`**: `supply.variable` is a reactive `VariableModifier`. Adding a `+10` modifier increases supply by at least 10 (the reactive demand chain may cause a slightly larger change). Tests check direction only, not exact delta.
- **`tradeFactor`**: the default scenario has a small `tradeFactor` (~0.156) from dirt path terrain access even with no Roads built. The test checks `>= 0`, not `== 0`.
- **`deactivateBonus` precision**: the reactive chain introduces tiny floating-point drift after activate/deactivate. Test uses 1dp tolerance.
- **`workerProduction`**: `filledJobs` is clamped by `totalJobs`. Tests force farm to size 1 and start from 0 workers to ensure room to add one.

### `Settlement`
- **`_nameIsDefault`**: boolean flag initialized to `true` in the `Settlement` constructor. Set to `false` when the player manually edits the settlement name (via the side panel inline edit). Used by `Character.changeCulture()` to decide whether to auto-rename the settlement when the player changes culture.

---

## `bonus.js` — Bonus System

### How a bonus is applied and undone

`bonus.apply(target)` puts the effect on a settlement or character and returns a function that undoes exactly that. It returns nothing when there is nothing to undo: permanent changes, and temporary bonuses that remove themselves.

A bonus never stores anything about its target, because one bonus object can be active on several targets (the harvest covers all settlements, a trait covers all settlements of the character). The target remembers the undo functions instead: `Settlement` and `Character` each have an `ActiveBonuses` (a Map of bonus → undo function).

**Always use `target.activateBonus(bonus)` and `target.deactivateBonus(bonus)`**, never `bonus.apply()` directly. Activating a bonus twice on the same target, or deactivating one that isn't active, throws.

### Hierarchy

```
Bonus (abstract)
├── SettlementBonus (abstract)
│   ├── SimpleSettlementModifier
│   │   ├── GeneralProductivityBonus
│   │   ├── HealthBonus
│   │   ├── HappinessBonus
│   │   ├── LocalLegitimacyBonus
│   │   └── CoalDemandBonus              (the coal that people need for heating)
│   ├── SpecificBuildingProductivityBonus
│   ├── SpecificBuildingEfficiencyBonus  (fewer inputs, same output)
│   ├── SpecificBuildingMaxSizeBonus
│   ├── SpecificBuildingChangeSizeBonus  (permanent)
│   ├── UnlockBuildingBonus              (permanent)
│   ├── UnlockBuildingUpgradeBonus       (permanent)
│   ├── AddNewBuildingBonus              (permanent)
│   ├── ChangePriceBonus
│   ├── TemporaryModifierBonus           (removes itself)
│   │   ├── TemporaryHappinessBonus
│   │   ├── TemporaryHealthBonus
│   │   ├── TemporaryLocalLegitimacyBonus
│   │   └── TemporaryGeneralProductivityBonus
│   └── ChangePopulationBonus            (permanent; never kills more than there are, see countDeaths())
└── CharacterBonus (abstract)
    ├── SimpleCharacterModifier
    │   ├── LegitimacyBonus
    │   ├── StrategyBonus
    │   ├── DiplomacyBonus
    │   └── AdministrationBonus
    └── TemporaryCharacterBonus          (removes itself)
        └── TemporaryLegitimacyBonus
```

### `SimpleSettlementModifier`

- `variableAccessor`: string key on settlement (e.g. `"generalProductivity"`)
- `amount`: number or Variable
- `type`: `multiplication` (default) or `addition`
- `apply(settlement)`: adds a new `VariableModifier` to `settlement[variableAccessor]`

**Texts of additions say "(before multipliers)"** (`BEFORE_MULTIPLIERS`): within a Variable all additions come before all multiplications, so an added amount is scaled by every multiplier of that Variable. A fire's "-0.08 happiness" became -0.065, a "+0.3 trade factor" 0.24. That is the priority system working as meant (decided 2026-12-18: keep the maths, say it in the text). The same for `SimpleCharacterModifier` and the temporary bonuses. A percentage is of what comes before it, which is the total, except for the legitimacy bonus of the difficulty: it is added after everything (`customPriority` 50), so "Decrease legitimacy by 8%" changed the total by 2% with the bonus of 2 that the random games use.

### `TemporaryModifierBonus` / `TemporaryCharacterBonus`

Interpolates effect from full to zero over `duration` ticks (`addFadingModifier()`):
- `durationFactor` = (currentTime - startTime) / duration, clamped 0..1
- For `addition`: modifier = `amount × (1 - durationFactor)`
- For `multiplication`: modifier = `amount + durationFactor × (1 - amount)` (interpolates from `amount` to 1)

Self-removes via timer subscription that returns `false` when `durationFactor >= 1`.

It deliberately has no undo function: most events last a day, but their effects should last the full `duration`.

### `setOrigin(origin, rename=true)`

Called on all bonuses when they are added to a `Trait`, `Event`, `Terrain` or `Research` ("research Basic Administration"). Appends `" from {origin}"` to the bonus name, so that two lines in a tooltip can be told apart. Without a name, a `SimpleSettlementModifier` or `SimpleCharacterModifier` is called after what the player sees ("productivity bonus", not "generalProductivity bonus").

---

## `market.js` — Market

### Construction

Per resource (only resources with `storageMultiplier` are tradeable):
- `desiredSellProp`: Variable (0..marketAmountFactor) — player-set sell proportion. Despite the name "Prop", these are amounts per inhabitant per day, and their names say so ("wanted sales of X per inhabitant per day", "purchases of X per inhabitant per day")
- `buyProp`: Variable (0..marketAmountFactor) — player-set buy proportion; zeroed when bankrupt
- `desiredSellAmount` = population × desiredSellProp
- `desiredBuyAmount` = population × buyProp
- `buyAmount` = the smallest of `desiredBuyAmount` and `roomToBuy`: only what fits is bought
- `roomToBuy` = storage − `startOfDay` − `supplyBesidesPurchases` + `wantedToday` (at least 0). These three Variables of the `ResourceStorage` leave the purchase out, so it doesn't depend on itself. `wantedToday` is the sum of what everyone wants at a full share (set in `ResourceAllocator.makeRounds()`), also the market's own sales; a building that lacks another input uses less, and then a little can still overflow. A full storage that is used every day buys exactly that use, every day
- `actualSellPropProp`: from `resourceStorage.addDemand('market', desiredSellAmount, usePriority.market)`
- `actualSellProp` = desiredSellProp × actualSellPropProp
- `actualSellAmount` = population × actualSellProp
- `marketSellPrice` = idealPrice × marketSellPriceFactor
- `marketBuyPrice` = idealPrice × marketBuyPriceFactor
- `netIncome` = actualSellAmount × marketSellPrice - buyAmount × marketBuyPrice
- `overflowSold` = min(`expectedExcess`, `tradeLimit` - actualSellAmount), where `tradeLimit` = population × marketAmountFactor. So normal sales and overflow share one limit per resource, the same as for buying (decided 2026-12-17)
- `overflowLost` = `expectedExcess` - `overflowSold`. Shown in red in the Trading tab and with the resources
- `autoSellIncome` = overflowSold × marketSellPrice. Shown in Trading tab when non-zero.

After all per-resource objects are built:
- `netMarketIncome`: Variable summing all `netIncome` Variables via addition modifiers
- `totalAutoSellIncome`: Variable summing all `autoSellIncome` Variables via addition modifiers. Wired into `faction.totalAutoSellIncome` (SumAggModifier) → `treasury` modifier so auto-sell income appears in the treasury tooltip breakdown.

### Price Factors

`defaultPenalty = 0.35`:
- `marketSellPriceFactor` = 0.65 + tradeFactor^0.75 × 0.28 (capped at 1.0)
- `marketBuyPriceFactor` = 1.35 - tradeFactor^0.75 × 0.28 (floored at 1.0)
- `marketAmountFactor` = tradeFactor^0.75 + 0.25 (max trade volume as proportion of population)

All three use `scaledAddition` with `exponent: 0.75` on `tradeFactor` — diminishing returns on road investment. `tradeFactor` has a minimum of 0: a negative one (Blizzard) would give NaN here.

### Bankruptcy

`buyProp` has a `scaledMultiplication` modifier: `bias=1, scale=-1` on the settlement's `bankrupt` Variable, which `setLeader()` connects to the leader's faction.
- When `bankrupt=0`: multiplier = 1 (no effect)
- When `bankrupt=1`: multiplier = 0 (zeroes out buy proportion). The base value (what the player chose) stays: `MarketResourceComponent` shows it as "(0.63 chosen, paused while bankrupt)" whenever `buyProp.currentValue < baseValue`, and `updateWarnings()` sends a message listing the purchases that resume when the bankruptcy ends (only if there are any)

### `setNewIdealPrices(idealPrices)`

Updates base values of all `marketSellPrice` and `marketBuyPrice` Variables.

### `MarketResourceComponent` (updated)
- Now accepts a `resourceStorage` prop (passed from `SettlementComponent.renderTradingTab()`).
- When `resourceStorage.cumulates` is true, renders a `CumulatorComponent` showing the current storage amount and expected daily change — the same display as the resources section in the Distribution tab.
- `SettlementComponent.renderTradingTab()` finds the matching `ResourceStorage` for each market resource via `s.resourceStorages.find(rs => rs.resource === mr.resource)` and passes it as `resourceStorage` prop.

### `MarketResourceComponent`

- Subscribes to `buyProp`, `desiredSellProp`, `marketSellPrice`, `autoSellIncome`, `overflowLost`
- Shows sell price, buy price, sell/buy proportions (only if non-zero), net income (only if trading)
- Shows `autoSellIncome` as a `VariableComponent` when there is any
- Buy/Sell buttons call `buyFromMarket` prop, and are disabled without `canBuy`/`canSell`

### `changeTrade(marketResource, direction, amount)`

Used by the `buy` and `sell` actions of `playerActions.js`:
- Positive direction (buy): if `buyProp > 0` or `desiredSellProp = 0`, increase `buyProp`; else decrease `desiredSellProp`
- Negative direction (sell): if `desiredSellProp > 0` or `buyProp = 0`, increase `desiredSellProp`; else decrease `buyProp`
- Amount in the UI: 0.01 per click, 0.05 with Ctrl, 0.10 with Shift
- Asking for more than `marketAmountFactor` gives that maximum (the Variable clamps itself); the tooltip then says "Set by player, but at most the Market amount factor"

### Known Issues

1. **Trade exploit**: settlements with different building productivities will have different ideal prices. A settlement with high farm productivity has cheap food — it can sell food cheaply and buy it back expensively at another settlement, creating an arbitrage loop. Noted in top-level knowledge.md.
2. **`marketAmountFactor` starts at 0.25** even with `tradeFactor=0` — some trading is always possible regardless of roads
3. **Market only shows resources with `storageMultiplier`**: flow resources (housing, roads, tools, etc.) cannot be traded, which is correct but means the market panel is sparse early game

### Developer Notes

> From `handwritten_notes.md`. Do not implement without confirmation.

- **Auto-sell excess goods**: ✅ **Implemented and fully reactive**. When storage is full and production overflows, the excess is automatically sold to the market at the current sell price for **all** tradeable resources (no opt-in required), up to the trade limit. Income flows through the Variable system: per-resource `marketResource.autoSellIncome` Variable → `market.totalAutoSellIncome` → `faction.totalAutoSellIncome` (SumAggModifier) → `treasury` modifier. This makes auto-sell income visible in the treasury tooltip breakdown immediately — no timer tick required. The `autoSellIncome` Variable is also shown per-resource in the Trading tab when non-zero.

  **Architecture**: `autoSellIncome = overflowSold × marketSellPrice`, see Construction above. `expectedExcess` is a reactive Variable on `ResourceStorage` that subscribes to `amount`, `supply`, `demand`, and `totalStorage` — it updates immediately whenever any of these change. There is no imperative per-tick update; `Settlement.autoSellExcessGoods()` has been removed.

  **Bug 1 fixed**: `Cumulator.excessAmount` was always 0 because `aggregate()` used `expectedChange = currentValue - baseValue`, and `currentValue` is already clamped to `max`. Fix: `aggregate()` now applies all modifiers to `baseValue` directly (without clamping) to get the true uncapped value before comparing to `max`.

  **Bug 2 fixed**: `autoSellIncome` was set imperatively once per tick (after `treasury.aggregate()` had already banked the value), causing a one-tick display lag. Fix: `autoSellIncome` is now a reactive Variable chain (`expectedExcess × marketSellPrice`) that updates immediately when supply/demand/storage changes.
- **Buy inputs without producing them**: The developer wants settlements to be able to buy resources on the market even if they don't produce them (e.g. buy iron without an iron mine). Currently market resources are only registered for resources the settlement produces. This would require registering market entries for all tradeable resources regardless of whether a building produces them.
- **Tavern/entertainment should improve trade modifier**: Currently `entertainment` has no effect on `tradeFactor`. The developer intends to add this connection.
- **"Buy/sell now" button**: Allow buying/selling as much as possible immediately from storage. Developer notes this may be unbalanced.
- **Productivity breakdown in building UI**: Resource buildings should show a breakdown of what is affecting their productivity (terrain, crop blight, research, etc.) so the player can understand the numbers.

---

## `rationing.js` — Rationing System

### `getBasePopDemands()`

Returns a dict of demand objects, one per consumable resource. Each demand has:
- `resource`: the `Resource` object
- `idealAmount`: Variable (units per person per tick at full rations)
- `effects`: array of effect descriptors
- `alwaysFullRations`: if true, excluded from the rationing UI (always demands full amount)