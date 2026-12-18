import {
    Farm, Housing, LumberjacksHut, CharcoalKiln, Storage, ConstructionSite,
    Toolmaker, WeaponMaker, Bowyer, Brewery, Apothecary, Roads,
} from './settlement/building';
import { Resources } from './settlement/resource';
import { Research } from './settlement/research';
import { Farmlands, Marshlands, Woodlands, Mountains, NoTerrain } from './settlement/terrain';
import {
    MilitaryUpbringing, NobleUpbringing, MerchantUpbringing, PeasantUpbringing,
    SmoothTalker, Intelligent, Strategic, Witty, Careful, Brave,
    Regalia, Ledger, Sword, JoustingChampion,
    Orator, Officer, PoliticalVeteran, SuccessfulMerchant,
} from './character';
import {
    BanditRaid, CropBlight, Pestilence, WarmSpell, Blizzard,
    NomadsArrive, MerchantBoom, CourtIntrigue,
} from './events';

/**
 * scenarios.js
 *
 * Scenario definitions for the Dark Ages game.
 *
 * A scenario is a plain object that the Game constructor reads to customise
 * the starting state. Building names and resource names are referenced via
 * their class static properties (e.g. Farm.name, Resources.wood.name) so
 * that renames are caught at import time rather than silently breaking.
 *
 * Shape of a scenario object:
 * {
 *   id: string,                  // unique key
 *   name: string,                // display name
 *   description: string,         // shown in scenario select UI
 *
 *   // --- Settlement setup ---
 *   startingPopulation: number,  // player settlement starting population (default 37)
 *   startingTreasury: number,    // starting treasury gold (default 10)
 *   startingResources: {         // the amount of these resources, instead of the default
 *     [resourceName]: number     // e.g. { wood: 200, iron: 50 }
 *   },
 *   startingBuildingSizes: {     // force specific building sizes at start
 *     [buildingName]: number     // e.g. { Farm: 3, Housing: 2 }
 *   },
 *   startingBuildingUpgrades: {  // force building upgrades at start (by upgrade index)
 *     [buildingName]: number     // e.g. { Housing: 1 } means first upgrade applied
 *   },
 *   startingArmy: {              // pre-arm soldiers at start
 *     [unitResourceName]: number // e.g. { 'iron spears': 5 }
 *   },
 *
 *   // --- Research ---
 *   // Array of research item names to pre-research (faction research tree).
 *   // Items are activated in order, so dependencies are satisfied if listed correctly.
 *   preResearched: string[],
 *
 *   // --- Character setup ---
 *   // If true, player character traits are pre-filled with sensible defaults
 *   // so the game doesn't force-stop on day 1 for trait selection.
 *   skipTraitSelection: boolean,
 *   // Pre-set specific trait names (by trait group key). If skipTraitSelection is true
 *   // and this is not set, sensible defaults are chosen automatically.
 *   playerTraits: {
 *     childhoodTrait?: string,
 *     abilityTrait?: string,
 *     personalityTrait?: string,
 *     fameTrait?: string,
 *     trinketTrait?: string,
 *   },
 *
 *   // --- Difficulty modifiers (applied via _applyScenario) ---
 *   researchRateMultiplier: number | null,   // null = no modifier; e.g. 1.15 = +15% research
 *   generalProductivityBonus: number | null, // null = no modifier; multiplicative e.g. 1.05
 *   legitimacyBonus: number | null,          // null = no modifier; additive e.g. 0.05
 *   eventBanUntilDay: number | null,         // null = no ban; number = ban all settlement events until this day
 *
 *   // --- Debug / event forcing ---
 *   // Force specific events to fire on day 1 (by event class name).
 *   forceEventsOnDayOne: string[],
 *   // Override the bandit raid ban period (default: 2 years = 24 ticks).
 *   // Set to 0 to allow bandit raid to fire immediately.
 *   banditRaidBanDays: number | null,
 *
 *   // The rations that the player starts with, by good (1 = a full ration). Default: full rations.
 *   startingRations: {[resourceName]: number},
 * }
 */

/**
 * Available terrain options for the player settlement in a New Game.
 * The id is the terrain class name — game.js resolves it via Terrains (terrain.js).
 */
export const TERRAIN_OPTIONS = [
    {
        id: Marshlands.name,
        label: 'Marshlands',
        description: 'Bog iron pit and peat bog available. Good for apothecary. Weaker farming and construction.',
    },
    {
        id: Farmlands.name,
        label: 'Farmlands',
        description: 'Strong farming. Weaker apothecary and lumber. Coal pit available.',
    },
    {
        id: Woodlands.name,
        label: 'Woodlands',
        description: 'Excellent lumber and apothecary. Hunting cabin bonus and extra max size. Weaker farming and construction.',
    },
    {
        id: Mountains.name,
        label: 'Mountains',
        description: 'Coal mine and iron mine bonuses. Weaker farming and construction.',
    },
];

/**
 * Difficulty preset definitions.
 * These are used by ScenarioSelectUI to populate the difficulty preset buttons
 * and to set the slider limits for the "New Game" scenario.
 *
 * The "intended" preset is the hardest allowed (lower bound for sliders).
 * The "easy" preset is the easiest allowed (upper bound for sliders).
 */
export const DIFFICULTY_PRESETS = {
    intended: {
        id: 'intended',
        label: 'Intended',
        description: 'Standard start with a one-year grace period before events begin.',
        startingTreasury: 10,
        researchRateMultiplier: null,
        generalProductivityBonus: null,
        legitimacyBonus: null,
        eventBanUntilDay: 12,   // 1 year = 12 days
        skipTraitSelection: false,
        goodFirstYearHarvest: true,  // Force a decent (not amazing) first harvest
        startingLabourTime: 500,    // Intended difficulty: standard labour time
        battleCasualtyDeathRate: 0.4, // 40% of battle casualties die; 60% are only injured
    },
    easy: {
        id: 'easy',
        label: 'Easy',
        description: 'Extra gold, research bonus, productivity boost, legitimacy boost, and two years before events begin.',
        startingTreasury: 30,
        researchRateMultiplier: 1.15,
        generalProductivityBonus: 1.05,
        legitimacyBonus: 0.05,
        eventBanUntilDay: 24,   // 2 years = 24 days
        skipTraitSelection: false,
        goodFirstYearHarvest: true,  // Force a decent (not amazing) first harvest
        startingLabourTime: 1000,   // Easy difficulty: double labour time
        battleCasualtyDeathRate: 0.2, // 20% of battle casualties die on easy; 80% are only injured
    },
};

/**
 * Slider limits for the difficulty options panel.
 * Min = hardest allowed (Intended values), Max = easiest allowed (Easy values).
 * These are derived from DIFFICULTY_PRESETS to keep them in sync.
 */
export const DIFFICULTY_SLIDER_LIMITS = {
    startingTreasury:          { min: 10,   max: 30,   step: 5,    default: 10 },
    researchRateMultiplier:    { min: 1.0,  max: 1.15, step: 0.01, default: 1.0,  nullMeaning: 1.0 },
    generalProductivityBonus:  { min: 1.0,  max: 1.05, step: 0.01, default: 1.0,  nullMeaning: 1.0 },
    legitimacyBonus:           { min: 0.0,  max: 0.05, step: 0.01, default: 0.0,  nullMeaning: 0.0 },
    eventBanUntilDay:          { min: 12,   max: 24,   step: 1,    default: 12 },
    startingLabourTime:        { min: 500,  max: 1000, step: 50,   default: 500 },
    // Fraction of battle casualties that are permanent deaths (rest are injured and recover).
    // Intended = 0.4 (40% die), Easy = 0.2 (20% die). Slider goes from hard (0.4) to easy (0.2).
    battleCasualtyDeathRate:   { min: 0.2,  max: 0.4,  step: 0.05, default: 0.4 },
};

export const SCENARIOS = {
    newGame: {
        id: 'newGame',
        name: 'New Game',
        description: 'Standard start. Set up your leader, then manage your settlement from scratch. Choose a difficulty preset or customise the options below.',
        startingPopulation: 37,
        startingTreasury: 10,
        startingResources: {},
        startingBuildingSizes: {},
        startingBuildingUpgrades: {},
        startingArmy: {},
        preResearched: [],
        skipTraitSelection: false,
        playerTraits: {},
        forceEventsOnDayOne: [],
        banditRaidBanDays: null, // null = use default (2 years)
        // Terrain for the player settlement (class name string, matched in game.js)
        playerTerrain: Marshlands.name,
        // Difficulty modifiers — set to Intended defaults
        researchRateMultiplier: null,
        generalProductivityBonus: null,
        legitimacyBonus: null,
        eventBanUntilDay: 12,   // 1 year grace period (Intended default)
        goodFirstYearHarvest: true,  // Force a decent (not amazing) first harvest
        startingLabourTime: 500,    // Intended default: 500 labour time
        battleCasualtyDeathRate: 0.4, // Intended default: 40% of casualties die
    },

    testScenario: {
        id: 'testScenario',
        name: 'Test Scenario',
        description: [
            'Skips trait selection and pre-builds a mid-game settlement.',
            'The settlement has decent buildings, research, and a small army.',
            'Events fire at normal rates — no forced day-1 raid.',
        ].join(' '),
        startingPopulation: 80,
        startingTreasury: 500,
        startingResources: {
            [Resources.wood.name]:           500,
            [Resources.stone.name]:          300,
            [Resources.iron.name]:           100,
            [Resources.food.name]:           800,
            [Resources.coal.name]:           300,
            [Resources.stoneWeaponry.name]:  30,
            [Resources.ironWeaponry.name]:   25,
            [Resources.bows.name]:           15,
        },
        startingBuildingSizes: {
            // Scaled for 80 population.
            // Core production
            [Farm.name]:             7,
            [Housing.name]:          8,  // upgraded to wooden huts → 10 housing/size → 80 housing for 80 pop
            [LumberjacksHut.name]:   3,
            [CharcoalKiln.name]:     3,
            [Storage.name]:          5,
            [ConstructionSite.name]: 3,
            // Tools
            [Toolmaker.name]:        2,  // upgraded to iron blacksmith → produces iron tools
            // Military
            [WeaponMaker.name]:      3,
            [Bowyer.name]:           2,
            // Quality of life
            [Brewery.name]:          2,
            [Apothecary.name]:       1,
            [Roads.name]:            2,
        },
        startingBuildingUpgrades: {
            [Housing.name]:    0,  // Wooden Huts (upgrade index 0)
            [Roads.name]:      0,  // Gravel Paths (upgrade index 0)
            [WeaponMaker.name]: 0, // Military Blacksmith (Iron) (upgrade index 0)
            [Toolmaker.name]:  0,  // Blacksmith (Iron) (upgrade index 0)
        },
        startingArmy: {
            [Resources.ironSpears.name]:   10,
            [Resources.shortbowmen.name]:  8,
        },
        preResearched: [
            // Military (needed for iron weaponry upgrade)
            Research.tree.military[0].name,   // Stone Weaponry
            Research.tree.military[1].name,   // Bowyery and Fletching
            Research.tree.military[2].name,   // Iron Weaponry
            // Housing
            Research.tree.housing[0].name,    // Wooden Huts
            // Roads
            Research.tree.roads[0].name,      // Gravel Paths
            // Agriculture
            Research.tree.agriculture[0].name, // Larger Plough
            // Tools
            Research.tree.tools[0].name,      // Stone Tools
            Research.tree.tools[1].name,      // Iron Tools — unlocks iron blacksmith upgrade on toolmaker
            // Quality of life (the brewery and the apothecary are built)
            Research.tree.brewing[0].name,    // Brewing
            Research.tree.health[0].name,     // Apothecary
        ],
        skipTraitSelection: true,
        playerTraits: {
            childhoodTrait: new MilitaryUpbringing().name,
            abilityTrait: new Strategic().name,
            personalityTrait: new Brave().name,
            fameTrait: new Officer().name,
            trinketTrait: new Sword().name,
        },
        forceEventsOnDayOne: [],
        banditRaidBanDays: null, // Normal 2-year ban period
        researchRateMultiplier: null,
        generalProductivityBonus: null,
        legitimacyBonus: null,
        eventBanUntilDay: null,
        goodFirstYearHarvest: true,
    },
};

/** The rations that the tutorial says to start with ("Keep food and coal rations at around 0.6 at the start", TutorialUI.js) */
export const TUTORIAL_STARTING_RATION = 0.6;

// banditRaid is the same as testScenario but with the bandit raid forced on day 1.
// Defined after SCENARIOS so it can spread testScenario.
SCENARIOS.banditRaid = {
    ...SCENARIOS.testScenario,
    id: 'banditRaid',
    name: 'Bandit Raid Playtest',
    description: 'Same as Test Scenario but with the bandit raid event forced on day 1.',
    forceEventsOnDayOne: [BanditRaid.name],
    banditRaidBanDays: 0, // Allow bandit raid immediately
    // At full rations the food ran out (question 69)
    startingRations: { [Resources.food.name]: TUTORIAL_STARTING_RATION, [Resources.coal.name]: TUTORIAL_STARTING_RATION },
};

export const SCENARIO_LIST = Object.values(SCENARIOS);
