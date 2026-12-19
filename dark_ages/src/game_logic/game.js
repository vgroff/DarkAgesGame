import {Settlement} from "./settlement/settlement";
import {Variable, VariableModifier, addition, multiplication, max, min} from './UIUtils';
import { roundNumber, titleCase } from "./utils";
import {Timer} from './timer'
import {daysInYear, seasons} from './seasons'
import { Farmlands, Marshlands, Terrains } from "./settlement/terrain";
import { HarvestEvent, BanditRaid } from "./events";
import { Character, Cultures, ChildhoodTraits, AbilityTraits, PersonalityTraits, FameTraits, TrinketTraits, CULTURE_RELIGION_COMPATIBILITY, getAllowedReligions, getDefaultReligion, getRandomCharacterName } from "./character";
import { TradeAgreement, judgeTrade } from "./diplomacy";
import { Resources } from "./settlement/resource";
import { bankingOrder } from "./settlement/allocation";
import { Logger, LOG_LEVELS } from "./logger";
export { TradeAgreement, judgeTrade };

// Map trait display names (as used in scenario config) to their constructors
const ALL_TRAIT_CLASSES = [
    ...ChildhoodTraits,
    ...AbilityTraits,
    ...PersonalityTraits,
    ...FameTraits,
    ...TrinketTraits,
];

/**
 * Runs `makeStart` with Math.random replaced: it gives the numbers in `numbers` first, and adds any new ones to it. So
 * the same list makes the same start again.
 */
function withRepeatableRandom(numbers, makeStart) {
    const random = Math.random;
    let next = 0;
    Math.random = () => {
        if (next === numbers.length) numbers.push(random());
        return numbers[next++];
    };
    try {
        makeStart();
    } finally {
        Math.random = random;
    }
}

class Game {
    /** @param startNumbers the random numbers of the start of an earlier game, to make the same start again (see startAgain()) */
    constructor(scenario, startNumbers = []) {
        this.startNumbers = startNumbers;
        withRepeatableRandom(startNumbers, () => this.setUp(scenario));
    }

    /** The same game again from the start of day 1: the same scenario, names and random characters. The old one stops. */
    startAgain() {
        this.gameClock.killTimer();
        return new Game(this._scenario, this.startNumbers);
    }

    setUp(scenario) {
        // scenario is an optional plain config object from scenarios.js.
        // If omitted, the default (vanilla) game is constructed.
        this._scenario = scenario || null;

        Logger.info('Game constructed', { scenario: scenario ? scenario.id || 'custom' : 'default' });

        this.gameClock = new Timer({name: 'Game timer', meaning: "Current day", every: 800, timeTranslator:(value) => {
            let year = parseInt(value/daysInYear) + 1;
            let day = value - (year - 1)*daysInYear + 1;
            let season = seasons[parseInt((day-1)*4/daysInYear)]
            return {day, season, year, text: `Day ${day}, ${titleCase(season)}, Year ${year}`}
        }});
        this.gameMessages = [];
        this.messageLog = []; // Permanent log — messages stay here once read; an unread warning that went out of date is taken back (takeBackUnreadMessage)
        this.warningsShown = new Set(); // Tracks which first-time warnings have been shown
        this.warningMessages = new Map(); // The message of each warning in warningsShown, to take it back while unread, see warnings.js
        this.isGameOver = false;
        this.rebellions = []; // Text for the game-over screen: each settlement of the player that rebelled, when, and how high the support was

        // Determine starting population from scenario (default 37)
        const startingPop = scenario?.startingPopulation ?? 37;

        // Resolve player terrain from scenario string (default: Marshlands)
        const terrainClassName = scenario?.playerTerrain ?? 'Marshlands';
        const TerrainClass = Terrains[terrainClassName] || Marshlands;
        if (scenario?.playerTerrain && !Terrains[scenario.playerTerrain]) {
            console.warn(`[Scenario] Unknown playerTerrain: "${scenario.playerTerrain}", defaulting to Marshlands`);
        }

        // Create player character. If scenario says skipTraitSelection, we will
        // fill traits after construction (before the timer is released).
        this.playerCharacter = new Character({name:"player", culture: new Cultures.Celtic(), isPlayer: true, gameClock: this.gameClock});

        // NPC character: random culture from all available cultures, default religion for that culture
        const npcCultureClasses = Object.values(Cultures);
        const NpcCultureClass = npcCultureClasses[Math.floor(Math.random() * npcCultureClasses.length)];
        const npcCulture = new NpcCultureClass();
        const npcReligion = getDefaultReligion(npcCulture);
        const npcName = getRandomCharacterName(npcCulture);
        this.npcCharacter = new Character({name: npcName, culture: npcCulture, religion: npcReligion, gameClock: this.gameClock, randomizeTraits: true});
        // battleCasualtyDeathRate: fraction of battle casualties that are permanent deaths.
        // Default 0.4 (40% die, 60% injured). Controlled by difficulty slider.
        this.battleCasualtyDeathRate = scenario?.battleCasualtyDeathRate ?? 0.4;

        this.settlements = [
            new Settlement({name: 'Village 1', gameClock: this.gameClock, leader: this.playerCharacter, startingPopulation: startingPop, terrain: new TerrainClass(), handleRebellion: this.handleRebellion.bind(this), addGameMessage: this.addGameMessage.bind(this), logMessage: this.logMessage.bind(this), battleCasualtyDeathRate: this.battleCasualtyDeathRate}),
            new Settlement({name: 'Village 2', gameClock: this.gameClock, leader: this.npcCharacter, startingPopulation: 35, terrain: new Farmlands(), handleRebellion: () => {}})
        ];
        const startingTreasury = scenario?.startingTreasury ?? 10;
        Logger.debug('Starting treasury', { amount: startingTreasury });
        this.treasury.setNewBaseValue(startingTreasury, 'starting treasury');

        // §1 NPC AI: prevent death spiral and offset lack of management
        const npcSettlement = this.settlements[1];
        const npcHappinessFloor = new Variable({ name: "NPC happiness floor", startingValue: 0.35 });
        const npcHealthFloor    = new Variable({ name: "NPC health floor",    startingValue: 0.6  });
        npcSettlement.happiness.addModifier(
            new VariableModifier({ variable: npcHappinessFloor, type: max, name: "NPC AI floor", customPriority: 6 })
        );
        npcSettlement.health.addModifier(
            new VariableModifier({ variable: npcHealthFloor, type: max, name: "NPC AI floor", customPriority: 6 })
        );
        npcSettlement.generalProductivity.addModifier(
            new VariableModifier({
                name: "NPC AI productivity buffer",
                startingValue: 1.15,
                type: multiplication,
                customPriority: 198
            })
        );
        npcSettlement.generalProductivity.addModifier(
            new VariableModifier({
                name: "NPC AI productivity floor",
                startingValue: 0.8,
                type: max,
                customPriority: 199
            })
        );

        // §1.1 NPC auto-research: once a year, every faction that leads a settlement and isn't the player's buys the cheapest
        // research it can (question 34: also the one that took a village of the player in a rebellion)
        this.gameClock.subscribe(() => {
            if (this.gameClock.currentValue % daysInYear !== 0) return;
            this.researchForNPCs();
        });

        this.tradeAgreements = []; // §5 active TradeAgreement instances (max 2)

        this.harvestEvent = new HarvestEvent({
            settlements: this.settlements,
            timer: this.gameClock,
            // Force a decent (not amazing) first harvest if the scenario requests it.
            forceGoodNextHarvest: scenario?.goodFirstYearHarvest ?? true,
            // Show a pop-up message to the player when the harvest fires.
            addGameMessage: this.addGameMessage.bind(this),
        });
        this.globalEvents = [
            this.harvestEvent
        ];
        
        // Initialize events
        this.initEvents();

        // Apply scenario overrides (building sizes, resources, research, traits, forced events).
        // This runs after all normal construction is complete so all systems are wired up.
        if (scenario) {
            Logger.info('Applying scenario', { id: scenario.id || 'custom' });
            this._applyScenario(scenario);
            // Auto-assign workers so pre-built buildings are staffed before the player
            // hits Play. Once is enough, as everything above is settled by now. Only runs for non-default scenarios (i.e. whenever _applyScenario
            // is called), since the default new game has no pre-built structures to staff.
            this.settlements[0].adjustJobs();
            // A good that the scenario sets to 0 was never really held, so its stock isn't shown for that (open question 72)
            this.settlements[0].resourceStorages.forEach(storage => { storage.heldOnce = storage.cumulates && storage.amount.currentValue > 0; });
        }

        // ── Day 1 behaviour ────────────────────────────────────────────────────
        //
        // On day 1 we want two things:
        //
        // 1. Trending variables (happiness, health) snap instantly to any change
        //    rather than slowly trending. We subscribe directly to happiness and
        //    health and call forceResetTrend() whenever they recalculate, so any
        //    UI change (rationing, workers, etc.) immediately snaps the displayed
        //    value to the long-term target. A re-entrancy guard prevents the
        //    forceResetTrend() call from triggering itself. Subscriptions are
        //    removed on day 2.
        //
        // 2. No population change on day 1. We add a `min` and `max` modifier to
        //    populationSizeChange that clamps it to exactly 1.0, so the Cumulator
        //    multiplies by 1 and population stays flat. The modifier is removed on
        //    the first tick, once day 1 is banked (so from day 2 on).

        // Population freeze: one modifier per settlement clamping populationSizeChange to 1
        const popFreezeModifiers = this.settlements.map(s => {
            const one = new Variable({ name: "day 1 pop freeze", startingValue: 1 });
            const modMin = new VariableModifier({ variable: one, type: min, name: "day 1 pop freeze min", customPriority: 500 });
            const modMax = new VariableModifier({ variable: one, type: max, name: "day 1 pop freeze max", customPriority: 500 });
            s.populationSizeChange.addModifier(modMin);
            s.populationSizeChange.addModifier(modMax);
            return { settlement: s, modMin, modMax };
        });

        // The pop freeze modifiers clamp populationSizeChange to 1, which causes
        // populationSizeInternal to recalculate to its startingValue (e.g. 80.65 for
        // banditRaid). This may increase populationSizeExternal above what it was when
        // adjustJobs() ran above, leaving some workers unemployed.
        // Re-run adjustJobs() for all player settlements to fill any new vacancies.
        if (scenario) {
            this.settlements.forEach(s => {
                if (s.unemployed?.currentValue > 0) s.adjustJobs();
            });
        }

        // ── Day 1 instant snap ──────────────────────────────────────────────────
        //
        // Subscribe to happiness and health directly. Whenever either recalculates
        // (triggered by any modifier change — rationing, workers, events, etc.),
        // call forceResetTrend() to snap trendingValueAtTurnStart to the new target.
        // This makes the displayed value immediately reflect the new long-term state.
        //
        // Re-entrancy guard: forceResetTrend() itself calls recalculate(), which
        // would re-trigger this subscription. The `snapping` flag prevents that.
        //
        // Subscriptions are removed on day 2 (first timer tick after Play is pressed).
        const snapSubs = [];
        this.settlements.forEach(s => {
            let snappingHappiness = false;
            let snappingHealth = false;

            const snapHappiness = () => {
                if (snappingHappiness) return;
                snappingHappiness = true;
                s.happiness.forceResetTrend();
                snappingHappiness = false;
            };
            const snapHealth = () => {
                if (snappingHealth) return;
                snappingHealth = true;
                s.health.forceResetTrend();
                snappingHealth = false;
            };

            s.happiness.subscribe(snapHappiness, 1000, 'day 1: snap happiness trend');
            s.health.subscribe(snapHealth, 1000, 'day 1: snap health trend');

            // Snap immediately so the UI shows correct values before Play is pressed.
            // We call recalculate() first to ensure all modifier chains have propagated
            // (some modifiers may not have fired their initial callbacks yet at this point
            // in the constructor), then forceResetTrend() snaps trendingValueAtTurnStart
            // to the fully-settled target value.
            s.happiness.recalculate('day 1 initial snap', 0);
            s.health.recalculate('day 1 initial snap', 0);
            s.happiness.forceResetTrend();
            s.health.forceResetTrend();

            snapSubs.push({ happiness: s.happiness, health: s.health, snapHappiness, snapHealth });
        });

        // Day 1 timer tick: re-snap after all supply/demand calculations have run
        // (fires at priority 1000, before TrendingVariable's own timer subscription)
        const snapTrendsOnDayOne = () => {
            if (this.gameClock.currentValue !== 1) return;
            snapSubs.forEach(({ happiness, health }) => {
                happiness.forceResetTrend();
                health.forceResetTrend();
            });
        };
        this.gameClock.subscribe(snapTrendsOnDayOne, 1000, 'day 1: snap trending on tick');

        // The first tick (the clock goes from 0 to 1, which the player sees as day 2): after the last snap above, happiness
        // and health trend again. Before, this waited for tick 2, so on day 2 an event (a raid) still snapped them at once.
        const stopSnapping = () => {
            if (this.gameClock.currentValue !== 1) return;
            this.gameClock.unsubscribe(stopSnapping);
            this.gameClock.unsubscribe(snapTrendsOnDayOne);
            snapSubs.forEach(({ happiness, health, snapHappiness, snapHealth }) => {
                happiness.unsubscribe(snapHappiness);
                health.unsubscribe(snapHealth);
            });
        };
        this.gameClock.subscribe(stopSnapping, 999, 'day 2: stop snapping happiness and health');

        // The first tick (the clock goes from 0 to 1, day 2 for the player): after everything of day 1 is banked, with the
        // population frozen, it changes again. So on day 2 it already shows what it will be at the end of day 2, as on any
        // other day. Before, this waited for tick 2, before the banking, so day 3 showed the change of two days at once
        // (question 73)
        const restoreOnDayTwo = () => {
            if (this.gameClock.currentValue !== 1) return;
            Logger.debug('Day 2: removing the population freeze');
            this.gameClock.unsubscribe(restoreOnDayTwo);

            // Remove population freeze modifiers
            popFreezeModifiers.forEach(({ settlement, modMin, modMax }) => {
                settlement.populationSizeChange.removeModifier(modMin);
                settlement.populationSizeChange.removeModifier(modMax);
            });
        };
        this.gameClock.subscribe(restoreOnDayTwo, bankingOrder.startSharing - 1, 'day 2: remove pop freeze');
    }

    // Each faction has its own treasury. These are the ones the player sees.
    get treasury() {
        return this.playerCharacter?.faction?.treasury;
    }
    get bankrupt() {
        return this.playerCharacter?.faction?.bankrupt;
    }

    /**
     * Apply a scenario config to the freshly-constructed game.
     *
     * Called at the end of the constructor when a scenario is provided.
     * All game systems (settlements, characters, events) are fully wired
     * before this runs, so it is safe to call settlement/character methods.
     *
     * @param {object} scenario — plain config object from scenarios.js
     */
    _applyScenario(scenario) {
        const playerSettlement = this.settlements[0];

        // ── 1. Building sizes ──────────────────────────────────────────────────
        // Applied first so storage capacity is correct before resources are added.
        // We use forceNewSize() to bypass resource cost checks.
        if (scenario.startingBuildingSizes) {
            for (const [buildingName, targetSize] of Object.entries(scenario.startingBuildingSizes)) {
                const building = playerSettlement.getBuildingById(buildingName); // By id, so that each of two coal mines can be set
                if (building) {
                    if (targetSize !== building.size.currentValue) {
                        building.forceNewSize(targetSize);
                        if (!building.unlocked && targetSize > 0) {
                            building.unlocked = true;
                        }
                    }
                } else {
                    console.warn(`[Scenario] Building not found: "${buildingName}"`);
                }
            }
        }

        // ── 2. Building upgrades ───────────────────────────────────────────────
        // Applied before resources so that upgrade side-effects (e.g. destroying
        // the old output resource via changeOutputResource(destroyOld=true)) don't
        // wipe out resources we've already added. E.g. upgrading WeaponMaker from
        // stone→iron destroys all stone weaponry in storage — we add weapons after.
        if (scenario.startingBuildingUpgrades) {
            for (const [buildingName, upgradeIndex] of Object.entries(scenario.startingBuildingUpgrades)) {
                const building = playerSettlement.getBuildingById(buildingName);
                if (!building) {
                    console.warn(`[Scenario] Building not found for upgrade: "${buildingName}"`);
                    continue;
                }
                // Apply upgrades sequentially up to and including upgradeIndex.
                // Building.upgrade() increments currentUpgradeIndex each call.
                while (building.currentUpgradeIndex <= upgradeIndex && building.upgrades[building.currentUpgradeIndex]) {
                    // Mark unlocked so the upgrade is visible in UI after the fact
                    building.upgrades[building.currentUpgradeIndex].unlocked = true;
                    building.upgrade(playerSettlement.resourceStorages, true);
                }
            }
        }

        // ── 3. Starting resources ──────────────────────────────────────────────
        // Applied after building upgrades so upgrade side-effects (e.g. destroying
        // old output resource) don't wipe out resources we've just added.
        if (scenario.startingResources) {
            for (const [resourceName, amount] of Object.entries(scenario.startingResources)) {
                const rs = playerSettlement.resourceStorages.find(
                    s => s.resource.name === resourceName
                );
                if (rs && rs.amount) {
                    // Always set to the specified amount (not additive) — allows zeroing defaults
                    rs.amount.setNewBaseValue(
                        Math.max(0, amount),
                        `scenario starting resource: ${resourceName}`
                    );
                    Logger.debug('Scenario: set starting resource', { resource: resourceName, amount });
                } else if (!rs) {
                    Logger.warn(`Scenario: unknown resource name "${resourceName}"`);
                    console.warn(`[Scenario] Unknown resource name: "${resourceName}"`);
                }
            }
        }

        // ── 4. Pre-research ────────────────────────────────────────────────────
        // Activate research items by name on the player's faction research tree.
        // Items are activated in the order listed, so dependencies must be listed first.
        if (scenario.preResearched && scenario.preResearched.length > 0) {
            const faction = this.playerCharacter.faction;
            if (faction) {
                const allItems = Object.values(faction.researchTree).flat();
                for (const researchName of scenario.preResearched) {
                    const item = allItems.find(r => r.name === researchName);
                    if (item && !item.researched) {
                        // Without paying for it
                        item.researched = true;
                        faction.settlements.forEach(settlement => faction.shareResearch(settlement));
                    } else if (!item) {
                        console.warn(`[Scenario] Research item not found: "${researchName}"`);
                    }
                }
            }
        }

        // ── 5. Pre-arm soldiers ────────────────────────────────────────────────
        // armSoldiers() deducts weapons from weapon storage and adds units to unit storage.
        // The startingResources step (above) must have already added the weapon resources.
        if (scenario.startingArmy) {
            for (const [unitName, count] of Object.entries(scenario.startingArmy)) {
                const unitResource = Object.values(Resources).find(r => r.name === unitName);
                if (!unitResource) {
                    Logger.warn(`Scenario: unit resource not found "${unitName}"`);
                    console.warn(`[Scenario] Unit resource not found: "${unitName}"`);
                    continue;
                }
                const success = playerSettlement.armSoldiers(unitResource, count);
                if (!success) {
                    Logger.warn(`Scenario: armSoldiers failed for "${unitName}" × ${count}`);
                    console.warn(`[Scenario] armSoldiers failed for "${unitName}" × ${count} — check weapon resources in startingResources`);
                } else {
                    Logger.debug('Scenario: armed soldiers', { unit: unitName, count });
                }
            }
        }

        // ── 6. Player traits (skipTraitSelection) ──────────────────────────────
        // If skipTraitSelection is set, fill all trait groups automatically.
        // playerTraits can specify exact trait names; otherwise sensible defaults are used.
        if (scenario.skipTraitSelection) {
            const traitNameMap = {};
            for (const TraitClass of ALL_TRAIT_CLASSES) {
                const instance = new TraitClass();
                traitNameMap[instance.name.toLowerCase()] = TraitClass;
            }

            const traitGroupKeys = ['childhoodTrait', 'abilityTrait', 'personalityTrait', 'fameTrait', 'trinketTrait'];
            const traitGroupChoices = {
                childhoodTrait: ChildhoodTraits,
                abilityTrait: AbilityTraits,
                personalityTrait: PersonalityTraits,
                fameTrait: FameTraits,
                trinketTrait: TrinketTraits,
            };

            for (const groupKey of traitGroupKeys) {
                // Skip if already set (e.g. from culture traits)
                if (this.playerCharacter.traitGroups[groupKey].trait) continue;

                let TraitClass = null;

                // Check if scenario specifies a trait for this group
                if (scenario.playerTraits && scenario.playerTraits[groupKey]) {
                    const specifiedName = scenario.playerTraits[groupKey].toLowerCase();
                    TraitClass = traitNameMap[specifiedName];
                    if (!TraitClass) {
                        console.warn(`[Scenario] Trait not found: "${scenario.playerTraits[groupKey]}" for group "${groupKey}"`);
                    }
                }

                // Fall back to first available choice for this group
                if (!TraitClass) {
                    TraitClass = traitGroupChoices[groupKey][0];
                }

                if (TraitClass) {
                    this.playerCharacter.addTrait(new TraitClass());
                }
            }
            // checkTraitsComplete() is called by addTrait, so the force-stop will be released
            // automatically once all 5 groups are filled.
        }

        // ── 6b. Player religion (playerReligion) ───────────────────────────────
        // If playerReligion is specified in the scenario, apply it to the player character.
        // This is a behind-the-scenes pre-fill (same pattern as playerTraits).
        // The player can still change it in the character editor.
        if (scenario.playerReligion) {
            const ALL_RELIGION_CLASSES = [
                ...Object.values(CULTURE_RELIGION_COMPATIBILITY).flatMap(entry => entry.allowed)
            ];
            // Deduplicate
            const uniqueReligionClasses = [...new Set(ALL_RELIGION_CLASSES)];
            const specifiedName = scenario.playerReligion.toLowerCase();
            const ReligionClass = uniqueReligionClasses.find(R => {
                const instance = new R();
                return instance.name.toLowerCase() === specifiedName;
            });
            if (ReligionClass) {
                this.playerCharacter.changeReligion(new ReligionClass());
            } else {
                console.warn(`[Scenario] Religion not found: "${scenario.playerReligion}"`);
            }
        }

        // ── 7. Bandit raid ban override ────────────────────────────────────────
        if (scenario.banditRaidBanDays !== null && scenario.banditRaidBanDays !== undefined) {
            const banditRaidEvent = playerSettlement.settlementEvents?.find(
                e => e instanceof BanditRaid
            );
            if (banditRaidEvent) {
                banditRaidEvent.bannedUntil = scenario.banditRaidBanDays;
            }
        }

        // ── 8. Force events on day 1 ───────────────────────────────────────────
        // We subscribe to the game clock and fire the specified events on the first tick.
        if (scenario.forceEventsOnDayOne && scenario.forceEventsOnDayOne.length > 0) {
            const forcedEventNames = new Set(scenario.forceEventsOnDayOne);
            const onDayOne = () => {
                if (this.gameClock.currentValue !== 1) return;
                this.gameClock.unsubscribe(onDayOne);

                for (const settlement of this.settlements) {
                    if (!settlement.settlementEvents) continue;
                    for (const event of settlement.settlementEvents) {
                        const className = event.constructor.name;
                        if (forcedEventNames.has(className)) {
                            // Override lastChecked so triggerChecks() won't block it
                            event.lastChecked = -event.checkEvery;
                            event.bannedUntil = -1e9;
                            // Fire directly
                            if (!event.isActive()) {
                                event.fire();
                            }
                        }
                    }
                }
            };
            // Priority 998 — fires just before the trend reset (999) on day 1
            this.gameClock.subscribe(onDayOne, 998, 'scenario: force events on day 1');
        }

        // ── 9. Research rate multiplier ────────────────────────────────────────
        // Adds a multiplication modifier to the Library building's productivity,
        // which increases the rate at which research points are produced.
        if (scenario.researchRateMultiplier != null) {
            const library = playerSettlement.getBuildings().find(b => b.name === 'library');
            if (library) {
                library.productivity.addModifier(new VariableModifier({
                    name: 'scenario research rate bonus',
                    startingValue: scenario.researchRateMultiplier,
                    type: multiplication,
                    customPriority: 50
                }));
            }
        }

        // ── 10. General productivity bonus ─────────────────────────────────────
        // Adds a multiplication modifier to the settlement's generalProductivity.
        if (scenario.generalProductivityBonus != null) {
            playerSettlement.generalProductivity.addModifier(new VariableModifier({
                name: 'scenario difficulty bonus',
                startingValue: scenario.generalProductivityBonus,
                type: multiplication,
                customPriority: 50
            }));
        }

        // ── 11. Legitimacy bonus ───────────────────────────────────────────────
        // Adds an addition modifier to the player character's legitimacy Variable. After all other effects, so that the
        // multipliers of traits don't scale it, and those then change the total by a bit less than their percentage.
        if (scenario.legitimacyBonus != null) {
            this.playerCharacter.legitimacy.addModifier(new VariableModifier({
                name: 'difficulty bonus (after all other effects)',
                startingValue: scenario.legitimacyBonus,
                type: addition,
                customPriority: 50
            }));
        }

        // ── 12. Event ban until day N ──────────────────────────────────────────
        // Sets bannedUntil on all player settlement events so they cannot fire
        // before the specified day. This gives the player a grace period.
        if (scenario.eventBanUntilDay != null && scenario.eventBanUntilDay > 0) {
            for (const settlement of this.settlements) {
                if (!settlement.settlementEvents) continue;
                for (const event of settlement.settlementEvents) {
                    // Don't override a ban that's already longer (e.g. BanditRaid default 2yr ban)
                    if (event.bannedUntil < scenario.eventBanUntilDay) {
                        event.bannedUntil = scenario.eventBanUntilDay;
                    }
                }
            }
        }

        // Note: we do NOT call forceResetTrend() here. The day-1 snap mechanism
        // (trendingUpSpeed/Down = 1 on day 1) handles instant convergence for all
        // settlements on the first tick, including any scenario-applied changes.

        // ── 13. Starting labour time ───────────────────────────────────────────
        // Override the labour time resource's starting amount if specified.
        // 500 = intended difficulty, 1000 = easy (more time for building/upkeep).
        if (scenario.startingLabourTime != null) {
            const labourTimeStorage = playerSettlement.resourceStorages.find(
                rs => rs.resource.name === 'labour time'
            );
            if (labourTimeStorage) {
                labourTimeStorage.amount.setNewBaseValue(
                    scenario.startingLabourTime,
                    `scenario starting labour time: ${scenario.startingLabourTime}`
                );
                Logger.debug('Scenario: set starting labour time', { amount: scenario.startingLabourTime });
            }
        }

        // ── 14. Starting rations ───────────────────────────────────────────────
        // The ration of a good, as the player sets it (1 is a full ration), e.g. the tutorial's rations in the bandit scenario
        if (scenario.startingRations) {
            for (const [resourceName, ration] of Object.entries(scenario.startingRations)) {
                const index = playerSettlement.rationResources.findIndex(resource => resource.name === resourceName);
                if (index === -1) {
                    console.warn(`[Scenario] Unknown ration: "${resourceName}"`);
                    continue;
                }
                playerSettlement.rationsDemanded[index].setNewBaseValue(ration, `scenario starting ration: ${ration}`);
            }
        }
    }

    initEvents() {
        if (this.globalEvents) {
            this.globalEvents.forEach(event => {
                if (event && event.eventShouldFire && event.eventShouldFire()) {
                    event.fire();
                }
            });
        }
    }

    init() {
        Logger.info('Game.init() called — re-wiring subscriptions after load');
        // Store current UI state before initializing
        const uiState = {
            selectedSettlement: this.selectedSettlement,
            selectedCharacter: this.selectedCharacter,
            openPanels: this.openPanels,
            scrollPositions: this.scrollPositions
        };
        
        // Pause all timers during initialization
        if (this.gameClock) {
            this.gameClock.stopTimer();
        }
        
        // Initialize all game objects first
        if (this.bankrupt) {
            this.bankrupt.init();
        }
        
        // Initialize all settlements
        if (this.settlements) {
            this.settlements.forEach(s => {
                if (s && s.init) {
                    s.init();
                }
            });
        }
        
        // Initialize treasury
        if (this.treasury) {
            this.treasury.init();
        }
        
        // Initialize and sync all events
        if (this.globalEvents) {
            this.globalEvents.forEach(event => {
                if (event && event.init) {
                    event.init();
                }
                
                // Ensure event timing is preserved
                if (event && event.isActive && event.isActive() && event.daysLeft) {
                    const remaining = event.daysLeft();
                    if (event.eventDuration) {
                        event.eventDuration.setNewBaseValue(remaining, 'restore event duration');
                    }
                }
            });
        }
        
        // Restore timer subscriptions
        if (this.gameClock) {
            this.gameClock.subscribe(() => {
                this.triggerChecks();
            });
        }
        
        // Restore treasury subscriptions
        if (this.treasury) {
            this.treasury.subscribe(() => this.playerCharacter.faction.updateBankruptcy());
        }
        
        // Initialize events after everything else is ready
        this.initEvents();
        
        // Restore UI state
        this.selectedSettlement = uiState.selectedSettlement;
        this.selectedCharacter = uiState.selectedCharacter;
        this.openPanels = uiState.openPanels;
        this.scrollPositions = uiState.scrollPositions;
        
        // Resume timer
        if (this.gameClock) {
            this.gameClock.startTimer();
        }
    }

    /**
     * Push a message to both the transient queue (shown as modal) and the permanent log.
     * Also logs at INFO level via the Logger singleton.
     * @param {string} message
     */
    addGameMessage(message) {
        this.gameMessages.push(message);
        this.logMessage(message);
    }
    /** Only in the message log, without a pop-up: for what the player just did, such as goods destroyed by a downgrade */
    logMessage(message) {
        const day = this.gameClock ? this.gameClock.currentValue : 0;
        this.messageLog.push({ text: message, day });
        // Log at GAME_MSG level so the "GAME" filter in the message log shows only these
        Logger.getLogger().log(LOG_LEVELS.GAME_MSG, message, { day });
    }

    /** Every faction that leads a settlement now, other than the player's, buys the cheapest research it can. Once each, in the order of the settlements */
    researchForNPCs() {
        const factions = new Set(this.settlements.map(settlement => settlement.leader).filter(leader => leader && !leader.isPlayer)
            .map(leader => leader.faction).filter(faction => faction !== this.playerCharacter.faction));
        for (const faction of factions) {
            const available = Object.values(faction.researchTree).flat().filter(item => faction.canResearch(item));
            if (available.length === 0) {
                Logger.debug('NPC auto-research: nothing available', { faction: faction.name, day: this.gameClock.currentValue });
                continue;
            }
            available.sort((a, b) => a.researchCost - b.researchCost);
            Logger.debug('NPC auto-research activated', { faction: faction.name, item: available[0].name, day: this.gameClock.currentValue });
            faction.activateResearch(available[0]);
        }
    }

    /** @param {number} rebellionSupport the total rebellion support that it reached, as the new leader starts from 0 */
    handleRebellion(settlement, goldTaken, rebellionSupport = 0) {
        const day = this.gameClock ? this.gameClock.currentValue : 0;
        Logger.warn(`Rebellion in ${settlement.name}`, { settlement: settlement.name, day });
        const dayText = this.gameClock ? this.gameClock.timeTranslator(day).text : `day ${day}`;
        this.rebellions.push(`${settlement.name} rebelled on ${dayText}, when its total rebellion support had reached ${roundNumber(rebellionSupport, 2)} (rebellion risk ${Math.round(rebellionSupport * 100)}%).`);
        this.addGameMessage(`${settlement.name} has rebelled (rebellion risk ${Math.round(rebellionSupport * 100)}%)! You have lost control of this settlement, and the rebels took half of your gold (${roundNumber(goldTaken, 1)}).`);
        if (this.playerCharacter.settlements.length === 0) {
            Logger.error('Game over — all settlements lost', { day });
            this.addGameMessage(`You have lost control of all your settlements! Game over.`);
            this.gameClock.forceStopTimer("game over");
            this.isGameOver = true;
        }
    }


    messageRead() {
        this.gameMessages.shift();
    }

    /** The last entry of the message log with this text, as an index, or -1 */
    _lastLogged(text) {
        for (let i = this.messageLog.length - 1; i >= 0; i--) {
            if (this.messageLog[i].text === text) return i;
        }
        return -1;
    }
    /**
     * Takes back a message that hasn't been read yet, because it is out of date (a warning whose problem went away): out
     * of the pop-ups and out of the message log (question 90). Does nothing if it was read already.
     * @returns {boolean} whether it was unread, and so taken back
     */
    takeBackUnreadMessage(message) {
        const index = this.gameMessages.indexOf(message);
        if (index < 0) return false;
        this.gameMessages.splice(index, 1);
        const logged = this._lastLogged(message);
        if (logged >= 0) this.messageLog.splice(logged, 1);
        Logger.getLogger().takeBack(LOG_LEVELS.GAME_MSG, message);
        return true;
    }
    /**
     * Changes the text of a message that hasn't been read yet (a warning that follows the numbers), in the pop-ups and in
     * the message log. Does nothing if it was read already.
     * @returns {boolean} whether it was unread, and so changed
     */
    rewordUnreadMessage(message, newMessage) {
        const index = this.gameMessages.indexOf(message);
        if (index < 0) return false;
        this.gameMessages[index] = newMessage;
        const logged = this._lastLogged(message);
        if (logged >= 0) this.messageLog[logged].text = newMessage;
        Logger.getLogger().reword(LOG_LEVELS.GAME_MSG, message, newMessage);
        return true;
    }

    triggerChecks() {
        if (this.globalEvents) {
            this.globalEvents.forEach(event => {
                if (event && event.eventShouldFire && event.eventShouldFire()) {
                    Logger.debug('Global event fired', { event: event.name, day: this.gameClock?.currentValue });
                    event.fire();
                }
            });
        }
    }
}

export default Game;
