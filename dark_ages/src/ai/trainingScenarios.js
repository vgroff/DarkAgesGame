/**
 * trainingScenarios.js
 *
 * Defines the matrix of training scenarios used to evaluate AI parameter sets.
 *
 * The "day 0" training environment:
 *   - All kinds of buildings, with more jobs than there are people
 *   - No starting resources (clean slate)
 *   - skipTraitSelection: true (no forced stop for trait selection)
 *   - eventBanUntilDay: 999 (no events during training)
 *   - goodFirstYearHarvest: true (deterministic harvest)
 *   - Health and happiness snap instantly (day-1 behaviour, already built into Game)
 *   - Population frozen on day 1 (already built into Game)
 *
 * We vary:
 *   - Terrain (Farmlands, Woodlands, Marshlands, Mountains)
 *   - Research unlocks (none, basic, advanced)
 *   - Population size: paired with research level (none→40, basic→60, advanced→80)
 *
 * This gives 4 × 3 = 12 training scenarios. HELD_OUT_SCENARIOS are 12 others, with more people and other
 * building sizes, to check that what was learned works elsewhere too.
 *
 * Buildings that research unlocks only exist if that research is done, like in a real game.
 */

import {
    Farm, Housing, LumberjacksHut, CharcoalKiln, Storage, ConstructionSite,
    Toolmaker, WeaponMaker, Bowyer, Brewery, Apothecary, Roads, Library,
    HuntingCabin, Quarry, Stonecutters, IronMine, Church, Tavern,
} from '../game_logic/settlement/building.js';
import { Resources } from '../game_logic/settlement/resource.js';
import { Research } from '../game_logic/settlement/research.js';
import { UnlockBuildingBonus } from '../game_logic/settlement/bonus.js';
import { Farmlands, Marshlands, Woodlands, Mountains } from '../game_logic/settlement/terrain.js';
import {
    NobleUpbringing, Strategic, Brave, Officer, Sword,
} from '../game_logic/character.js';
import { seededRandom } from './random.js';

// ---------------------------------------------------------------------------
// Research preset arrays
// ---------------------------------------------------------------------------

/** No research, so no bonuses, upgrades or buildings that need research */
const RESEARCH_NONE = [];

/** The first research of most categories */
const RESEARCH_BASIC = [
    Research.tree.housing[0].name,       // Wooden Huts
    Research.tree.tools[0].name,         // Stone Tools
    Research.tree.agriculture[0].name,   // Larger Plough
    Research.tree.roads[0].name,         // Gravel Paths
    Research.tree.brewing[0].name,       // Brewing (unlock Brewery)
    Research.tree.health[0].name,        // Apothecary (unlock)
    Research.tree.services[0].name,      // Tavern (unlock)
    Research.tree.military[0].name,      // Stone Weaponry
    Research.tree.mining[0].name,        // Quarrying (unlock Quarry → enables stone tools chain)
];

/** Basic research, plus brick houses, iron tools and weaponry, and improvements for farms, kilns and lumberjacks */
const RESEARCH_ADVANCED = [
    ...RESEARCH_BASIC,
    Research.tree.housing[1].name,       // Brick Houses
    Research.tree.tools[1].name,         // Iron Tools
    Research.tree.roads[1].name,         // Brick Roads
    Research.tree.agriculture[1].name,   // Selective Breeding
    Research.tree.agriculture[2].name,   // Heavy Plough
    Research.tree.charcoal[0].name,      // Larger Kilns
    Research.tree.woodcutting[0].name,   // Larger Axes
    Research.tree.mining[1].name,        // Stonecutting
    Research.tree.military[1].name,      // Bowyery and Fletching
    Research.tree.military[2].name,      // Iron Weaponry
    Research.tree.productivity[0].name,  // Basic Administration
    Research.tree.services[1].name,      // Church Architecture (unlock)
];

// ---------------------------------------------------------------------------
// Building size presets
// ---------------------------------------------------------------------------

/**
 * Building sizes for a given population. There are more jobs than people, so the AI has a real choice.
 * Buildings that need research that isn't done get size 0.
 *
 * @param {number} pop - population size
 * @param {string[]} preResearched - names of the research that is done
 * @param {() => number} random - if given, each size is also multiplied by a random number from 0.5 to 1.5
 * @returns {object} startingBuildingSizes map
 */
function buildingSizesForPop(pop, preResearched, random = null) {
    // Scale building sizes roughly with population.
    // These are generous sizes — the AI will have plenty of buildings to staff.
    const scale = pop / 40; // 1.0 at pop=40, 2.0 at pop=80, 3.0 at pop=120
    const s = (base) => Math.max(1, Math.round(base * scale * (random ? 0.5 + random() : 1)));
    const sizes = {
        [Storage.name]:          s(3),
        [Farm.name]:             s(6),
        [Housing.name]:          s(4),
        [HuntingCabin.name]:     s(4),       // game's maxSize=3 caps this naturally
        [LumberjacksHut.name]:   s(4),
        [CharcoalKiln.name]:     s(4),
        [ConstructionSite.name]: s(3),
        [Library.name]:          s(3),
        [Brewery.name]:          s(3),
        [Apothecary.name]:       s(3),
        [Roads.name]:            s(4),
        [Quarry.name]:           s(3),
        [Stonecutters.name]:     s(3),
        [IronMine.name]:         s(3),
        [Toolmaker.name]:        s(3),
        [WeaponMaker.name]:      s(3),
        [Bowyer.name]:           s(3),
        [Church.name]:           s(2),
        [Tavern.name]:           s(3),
    };
    const locked = getBuildingsLockedByResearch(preResearched);
    return Object.fromEntries(Object.entries(sizes).map(([name, size]) => [name, locked.has(name) ? 0 : size]));
}

/**
 * The buildings that some research unlocks, but none of the research that is done. They come from the research
 * tree itself, so they stay right when the tree changes.
 *
 * @param {string[]} preResearched - names of the research that is done
 * @returns {Set<string>} building names
 */
export function getBuildingsLockedByResearch(preResearched) {
    const locked = new Set();
    const unlocked = new Set();
    for (const research of Object.values(Research.tree).flat()) {
        for (const bonus of research.researchBonuses) {
            if (!(bonus instanceof UnlockBuildingBonus)) continue;
            (preResearched.includes(research.name) ? unlocked : locked).add(bonus.buildingName);
        }
    }
    unlocked.forEach(name => locked.delete(name));
    return locked;
}

/**
 * Building upgrades to apply (when research allows).
 * Applied for RESEARCH_BASIC and RESEARCH_ADVANCED.
 */
const BUILDING_UPGRADES_BASIC = {
    [Housing.name]:  0,  // Wooden Huts
    [Roads.name]:    0,  // Gravel Paths
};

const BUILDING_UPGRADES_ADVANCED = {
    [Housing.name]:    1,  // Brick Houses
    [Roads.name]:      1,  // Brick Roads
    [Toolmaker.name]:  0,  // Iron Blacksmith
    [WeaponMaker.name]: 0, // Military Blacksmith (Iron)
};

// ---------------------------------------------------------------------------
// Shared scenario base
// ---------------------------------------------------------------------------

const SHARED_BASE = {
    startingResources: {
        // Explicitly set ALL resources to 0 for a clean slate.
        // game.js _applyScenario now uses set (not add) semantics, so this overrides
        // any non-zero startingAmount defaults in resource.js.
        // labourTime and research are set via startingLabourTime (500) and left at 0 here
        // so the scenario's startingLabourTime override takes effect cleanly.
        [Resources.food.name]:           0,
        [Resources.coal.name]:           0,
        [Resources.beer.name]:           0,
        [Resources.medicinalHerbs.name]: 0,
        [Resources.wood.name]:           0,
        [Resources.stone.name]:          0,
        [Resources.stoneBricks.name]:    0,
        [Resources.iron.name]:           0,
        [Resources.stoneTools.name]:     0,
        [Resources.ironTools.name]:      0,
        [Resources.steelTools.name]:     0,
        [Resources.stoneWeaponry.name]:  0,
        [Resources.ironWeaponry.name]:   0,
        [Resources.steelWeaponry.name]:  0,
        [Resources.bows.name]:           0,
        [Resources.labourTime.name]:     0, // will be overridden by startingLabourTime below
        [Resources.research.name]:       0,
    },
    startingArmy: {},
    forceEventsOnDayOne: [],
    banditRaidBanDays: 999,  // No bandit raids during training
    eventBanUntilDay: 999,   // No events during training
    goodFirstYearHarvest: true,
    skipTraitSelection: true,
    playerTraits: {
        childhoodTrait: new NobleUpbringing().name,
        abilityTrait:   new Strategic().name,
        personalityTrait: new Brave().name,
        fameTrait:      new Officer().name,
        trinketTrait:   new Sword().name,
    },
    researchRateMultiplier: null,
    generalProductivityBonus: null,
    legitimacyBonus: null,
    startingTreasury: 0,
    startingLabourTime: 0,
    battleCasualtyDeathRate: 0.4,
};

// ---------------------------------------------------------------------------
// Generate the training scenario matrix
// ---------------------------------------------------------------------------

const TERRAINS = [
    Farmlands.name,
    Woodlands.name,
    Marshlands.name,
    Mountains.name,
];

// Population paired with research level: none→40, basic→60, advanced→80
const RESEARCH_PRESETS = [
    { label: 'none',     preResearched: RESEARCH_NONE,     upgrades: {},                        pop: 40 },
    { label: 'basic',    preResearched: RESEARCH_BASIC,    upgrades: BUILDING_UPGRADES_BASIC,   pop: 60 },
    { label: 'advanced', preResearched: RESEARCH_ADVANCED, upgrades: BUILDING_UPGRADES_ADVANCED, pop: 80 },
];

/**
 * @param {number} popFactor - times the population of the research preset
 * @param {() => number} random - if given, building sizes vary at random, see buildingSizesForPop()
 */
function createScenarios(idPrefix, popFactor, random = null) {
    const scenarios = [];
    for (const terrain of TERRAINS) {
        for (const researchPreset of RESEARCH_PRESETS) {
            const pop = Math.round(researchPreset.pop * popFactor);
            scenarios.push({
                ...SHARED_BASE,
                id: `${idPrefix}_${terrain}_${researchPreset.label}_pop${pop}`,
                name: `AI Training: ${terrain} / ${researchPreset.label} research / pop ${pop}`,
                description: `AI training scenario: ${terrain} terrain, ${researchPreset.label} research, population ${pop}.`,
                playerTerrain: terrain,
                startingPopulation: pop,
                preResearched: researchPreset.preResearched,
                startingBuildingSizes: buildingSizesForPop(pop, researchPreset.preResearched, random),
                startingBuildingUpgrades: researchPreset.upgrades,
            });
        }
    }
    return scenarios;
}

/**
 * The full training scenario matrix: 4 terrains × 3 research levels = 12 scenarios.
 * Population is paired with research level: none→40, basic→60, advanced→80.
 * @type {Array<object>}
 */
export const TRAINING_SCENARIOS = createScenarios('ai_training', 1);

/**
 * Not for training, only to check the result: the same terrains and research, with 25% more people (50, 75 and
 * 100) and other building sizes, so other choices.
 */
export const HELD_OUT_SCENARIOS = createScenarios('ai_held_out', 1.25, seededRandom(2026));

/** For quick runs during development */
export const QUICK_TRAINING_SCENARIOS = TRAINING_SCENARIOS.filter(s =>
    (s.playerTerrain === Farmlands.name || s.playerTerrain === Marshlands.name) &&
    s.id.includes('_basic_')
);
