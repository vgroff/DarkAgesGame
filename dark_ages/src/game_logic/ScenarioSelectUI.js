/**
 * ScenarioSelectUI.js
 *
 * Scenario selection screen shown before the game starts.
 *
 * Two modes:
 *   1. "New Game" — standard start; terrain always visible, difficulty presets always visible,
 *      advanced sliders collapsible.
 *   2. "Custom Scenario" — full playtest builder; load testScenario or banditRaid as a preset,
 *      then tweak population, treasury, terrain, resources, buildings, research, army, events,
 *      and difficulty modifiers. Buildings/research/army come from the loaded preset by default.
 *
 * Props:
 *   onStart: (scenarioConfig) => void
 *
 * Design rules:
 *   - No loose string literals for building names, resource names, or research names.
 *     Use Building.name static properties, Resources.x.name, and Research.tree.category[i].name.
 */

import React from 'react';
import {
    Box,
    Button,
    Checkbox,
    Divider,
    FormControlLabel,
    Grid,
    Slider,
    Typography,
} from '@mui/material';
import { SCENARIOS, DIFFICULTY_PRESETS, DIFFICULTY_SLIDER_LIMITS, TERRAIN_OPTIONS } from './scenarios';
import {
    BanditRaid, CropBlight, Pestilence, WarmSpell, Blizzard,
    NomadsArrive, MerchantBoom, CourtIntrigue,
} from './events';
import { Resources } from './settlement/resource';
import {
    Farm, Housing, LumberjacksHut, CharcoalKiln, Storage, ConstructionSite,
    Library, Toolmaker, WeaponMaker, Bowyer, Brewery, Apothecary, Roads,
    Quarry, Stonecutters, IronMine, HuntingCabin, Church, Tavern,
} from './settlement/building';
import { Research } from './settlement/research';
import { MilitaryUnits } from './settlement/military';
import { startingBuildings } from './settlement/settlement';
import { Terrains } from './settlement/terrain';

// ─── helpers ────────────────────────────────────────────────────────────────

function toSliderValue(field, value) {
    if (value === null || value === undefined) {
        return DIFFICULTY_SLIDER_LIMITS[field].nullMeaning ?? DIFFICULTY_SLIDER_LIMITS[field].default;
    }
    return value;
}

function fromSliderValue(field, sliderVal) {
    const limits = DIFFICULTY_SLIDER_LIMITS[field];
    if (limits.nullMeaning !== undefined && sliderVal === limits.nullMeaning) return null;
    return sliderVal;
}

/** What a scenario that doesn't mention the building gets: the size of a new settlement */
function getStartingSize(Building) {
    return startingBuildings.find(([StartingBuilding]) => StartingBuilding === Building)?.[1] ?? 0;
}

function difficultyFromScenario(scenario, currentTerrain) {
    return {
        startingTreasury:         scenario.startingTreasury         ?? DIFFICULTY_SLIDER_LIMITS.startingTreasury.default,
        researchRateMultiplier:   toSliderValue('researchRateMultiplier',   scenario.researchRateMultiplier),
        generalProductivityBonus: toSliderValue('generalProductivityBonus', scenario.generalProductivityBonus),
        legitimacyBonus:          toSliderValue('legitimacyBonus',          scenario.legitimacyBonus),
        eventBanUntilDay:         scenario.eventBanUntilDay         ?? DIFFICULTY_SLIDER_LIMITS.eventBanUntilDay.default,
        skipTraitSelection:       scenario.skipTraitSelection        ?? false,
        goodFirstYearHarvest:     scenario.goodFirstYearHarvest      ?? true,
        startingLabourTime:       scenario.startingLabourTime        ?? DIFFICULTY_SLIDER_LIMITS.startingLabourTime.default,
        battleCasualtyDeathRate:  scenario.battleCasualtyDeathRate   ?? DIFFICULTY_SLIDER_LIMITS.battleCasualtyDeathRate.default,
        playerTerrain:            currentTerrain ?? scenario.playerTerrain ?? 'Marshlands',
    };
}

function customFromScenario(scenario) {
    return {
        startingPopulation:         scenario.startingPopulation          ?? 37,
        startingTreasury:           scenario.startingTreasury            ?? 10,
        startingLabourTime:         scenario.startingLabourTime          ?? 500,
        playerTerrain:              scenario.playerTerrain               ?? 'Marshlands',
        researchRateMultiplier:     toSliderValue('researchRateMultiplier',   scenario.researchRateMultiplier),
        generalProductivityBonus:   toSliderValue('generalProductivityBonus', scenario.generalProductivityBonus),
        legitimacyBonus:            toSliderValue('legitimacyBonus',          scenario.legitimacyBonus),
        eventBanUntilDay:           scenario.eventBanUntilDay            ?? 0,
        battleCasualtyDeathRate:    scenario.battleCasualtyDeathRate     ?? 0.4,
        goodFirstYearHarvest:       scenario.goodFirstYearHarvest        ?? true,
        skipTraitSelection:         scenario.skipTraitSelection          ?? true,
        startingResources:          { ...(scenario.startingResources     ?? {}) },
        startingBuildingSizes:      { ...(scenario.startingBuildingSizes ?? {}) },
        startingBuildingUpgrades:   { ...(scenario.startingBuildingUpgrades ?? {}) },
        preResearched:              [...(scenario.preResearched          ?? [])],
        startingArmy:               { ...(scenario.startingArmy         ?? {}) },
        forceEventsOnDayOne:        [...(scenario.forceEventsOnDayOne   ?? [])],
        banditRaidBanDays:          scenario.banditRaidBanDays           ?? null,
        startingRations:            { ...(scenario.startingRations      ?? {}) }, // No slider: from the preset
    };
}

// ─── main component ──────────────────────────────────────────────────────────

class ScenarioSelectUI extends React.Component {
    constructor(props) {
        super(props);
        this.state = {
            selectedId: 'newGame',

            // New Game
            difficulty: difficultyFromScenario(DIFFICULTY_PRESETS.intended),
            activePreset: 'intended',
            difficultyOpen: false,

            // Custom Scenario
            custom: customFromScenario(SCENARIOS.testScenario),
            customPreset: 'testScenario',
            customSections: {
                popTreasury:    true,
                terrain:        true,
                buildings:      false,
                research:       false,
                army:           false,
                resources:      false,
                events:         false,
                difficultyMods: false,
            },
        };
    }

    // ── New Game helpers ────────────────────────────────────────────────────

    applyPreset(presetId) {
        const preset = DIFFICULTY_PRESETS[presetId];
        if (!preset) return;
        this.setState(prev => ({
            difficulty: difficultyFromScenario(preset, prev.difficulty.playerTerrain),
            activePreset: presetId,
        }));
    }

    setDifficultyField(field, val) {
        const isTerrain = field === 'playerTerrain';
        this.setState(prev => ({
            difficulty: { ...prev.difficulty, [field]: val },
            activePreset: isTerrain ? prev.activePreset : null,
        }));
    }

    // ── Custom Scenario helpers ─────────────────────────────────────────────

    loadCustomPreset(presetId) {
        const scenario = SCENARIOS[presetId];
        if (!scenario) return;
        this.setState({ custom: customFromScenario(scenario), customPreset: presetId });
    }

    setCustomField(field, val) {
        this.setState(prev => ({ custom: { ...prev.custom, [field]: val }, customPreset: null }));
    }

    setCustomResource(resourceName, val) {
        this.setState(prev => ({
            custom: { ...prev.custom, startingResources: { ...prev.custom.startingResources, [resourceName]: val } },
            customPreset: null,
        }));
    }

    setCustomBuildingSize(buildingName, val) {
        this.setState(prev => ({
            custom: { ...prev.custom, startingBuildingSizes: { ...prev.custom.startingBuildingSizes, [buildingName]: val } },
            customPreset: null,
        }));
    }

    setCustomBuildingUpgrade(buildingName, upgradeIndex) {
        // upgradeIndex: -1 = no upgrade, 0 = first upgrade, 1 = second upgrade
        this.setState(prev => {
            const upgrades = { ...prev.custom.startingBuildingUpgrades };
            if (upgradeIndex < 0) {
                delete upgrades[buildingName];
            } else {
                upgrades[buildingName] = upgradeIndex;
            }
            return { custom: { ...prev.custom, startingBuildingUpgrades: upgrades }, customPreset: null };
        });
    }

    toggleCustomResearch(researchName) {
        this.setState(prev => {
            const cur = prev.custom.preResearched || [];
            const next = cur.includes(researchName)
                ? cur.filter(r => r !== researchName)
                : [...cur, researchName];
            return { custom: { ...prev.custom, preResearched: next }, customPreset: null };
        });
    }

    setCustomArmyUnit(unitName, val) {
        this.setState(prev => ({
            custom: { ...prev.custom, startingArmy: { ...prev.custom.startingArmy, [unitName]: val } },
            customPreset: null,
        }));
    }

    toggleCustomEvent(eventName) {
        this.setState(prev => {
            const cur = prev.custom.forceEventsOnDayOne || [];
            const next = cur.includes(eventName) ? cur.filter(e => e !== eventName) : [...cur, eventName];
            return { custom: { ...prev.custom, forceEventsOnDayOne: next }, customPreset: null };
        });
    }

    toggleCustomSection(section) {
        this.setState(prev => ({
            customSections: { ...prev.customSections, [section]: !prev.customSections[section] },
        }));
    }

    // ── Config builder ──────────────────────────────────────────────────────

    buildFinalConfig() {
        const { selectedId, difficulty, custom } = this.state;

        if (selectedId === 'newGame') {
            const base = { ...SCENARIOS.newGame };
            base.startingTreasury         = difficulty.startingTreasury;
            base.researchRateMultiplier   = fromSliderValue('researchRateMultiplier',   difficulty.researchRateMultiplier);
            base.generalProductivityBonus = fromSliderValue('generalProductivityBonus', difficulty.generalProductivityBonus);
            base.legitimacyBonus          = fromSliderValue('legitimacyBonus',          difficulty.legitimacyBonus);
            base.eventBanUntilDay         = difficulty.eventBanUntilDay;
            base.skipTraitSelection       = difficulty.skipTraitSelection;
            base.goodFirstYearHarvest     = difficulty.goodFirstYearHarvest;
            base.startingLabourTime       = difficulty.startingLabourTime;
            base.battleCasualtyDeathRate  = difficulty.battleCasualtyDeathRate;
            base.playerTerrain            = difficulty.playerTerrain;
            return base;
        }

        if (selectedId === 'customScenario') {
            // testScenario provides the structural base (buildings, research, army, traits).
            // All custom fields overwrite the base values.
            const base = { ...SCENARIOS.testScenario };
            base.id                       = 'customScenario';
            base.name                     = 'Custom Scenario';
            base.startingPopulation       = custom.startingPopulation;
            base.startingTreasury         = custom.startingTreasury;
            base.startingLabourTime       = custom.startingLabourTime;
            base.playerTerrain            = custom.playerTerrain;
            base.researchRateMultiplier   = fromSliderValue('researchRateMultiplier',   custom.researchRateMultiplier);
            base.generalProductivityBonus = fromSliderValue('generalProductivityBonus', custom.generalProductivityBonus);
            base.legitimacyBonus          = fromSliderValue('legitimacyBonus',          custom.legitimacyBonus);
            base.eventBanUntilDay         = custom.eventBanUntilDay || null;
            base.battleCasualtyDeathRate  = custom.battleCasualtyDeathRate;
            base.goodFirstYearHarvest     = custom.goodFirstYearHarvest;
            base.skipTraitSelection       = custom.skipTraitSelection;
            base.startingResources        = { ...custom.startingResources };
            base.startingBuildingSizes    = { ...custom.startingBuildingSizes };
            base.startingBuildingUpgrades = { ...custom.startingBuildingUpgrades };
            base.preResearched            = [...custom.preResearched];
            base.startingArmy             = { ...custom.startingArmy };
            base.forceEventsOnDayOne      = [...custom.forceEventsOnDayOne];
            base.banditRaidBanDays        = custom.banditRaidBanDays;
            if (Object.keys(custom.startingRations).length > 0) base.startingRations = { ...custom.startingRations };
            return base;
        }

        return { ...SCENARIOS[selectedId] };
    }

    // ── render ──────────────────────────────────────────────────────────────

    render() {
        const { selectedId, difficulty, activePreset, difficultyOpen, custom, customPreset, customSections } = this.state;

        const CARDS = [
            { id: 'newGame',        name: 'New Game',        description: 'Standard start. Set up your leader, then manage your settlement from scratch.' },
            { id: 'customScenario', name: 'Custom Scenario', description: 'Build a custom mid-game playtest scenario. Load a preset or configure everything manually.' },
        ];

        return (
            <Box sx={{ minHeight: '100vh', backgroundColor: '#1a1208', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
                <Box sx={{ maxWidth: 720, width: '100%', backgroundColor: '#f5f0e8', border: '2px solid #8b6914', borderRadius: '4px', padding: '32px' }}>
                    <Typography variant="h4" sx={{ fontFamily: 'serif', color: '#3d2b00', textAlign: 'center', marginBottom: '8px', letterSpacing: '0.05em' }}>
                        Dark Ages
                    </Typography>
                    <Typography sx={{ color: '#6b5020', textAlign: 'center', marginBottom: '28px', fontSize: '14px', fontStyle: 'italic' }}>
                        Choose a scenario to begin
                    </Typography>

                    <Grid container spacing={2} sx={{ marginBottom: '24px' }}>
                        {CARDS.map(card => (
                            <Grid item xs={12} key={card.id}>
                                <Box
                                    onClick={() => this.setState({ selectedId: card.id })}
                                    sx={{
                                        padding: '14px 18px',
                                        border: selectedId === card.id ? '2px solid #8b6914' : '1px solid #c8b880',
                                        borderRadius: '3px',
                                        backgroundColor: selectedId === card.id ? '#fff8e8' : '#faf6ec',
                                        cursor: 'pointer',
                                        transition: 'all 0.15s',
                                        '&:hover': { backgroundColor: '#fff8e8', borderColor: '#a07820' },
                                    }}
                                >
                                    <Typography sx={{ fontWeight: selectedId === card.id ? 'bold' : 'normal', color: '#3d2b00', fontSize: '15px', marginBottom: '4px' }}>
                                        {card.name}
                                    </Typography>
                                    <Typography sx={{ color: '#6b5020', fontSize: '13px', lineHeight: 1.4 }}>
                                        {card.description}
                                    </Typography>
                                </Box>

                                {card.id === 'newGame' && selectedId === 'newGame' && (
                                    <DifficultyPanel
                                        difficulty={difficulty}
                                        activePreset={activePreset}
                                        difficultyOpen={difficultyOpen}
                                        onToggleDifficulty={() => this.setState({ difficultyOpen: !difficultyOpen })}
                                        onApplyPreset={id => this.applyPreset(id)}
                                        onSetField={(field, val) => this.setDifficultyField(field, val)}
                                    />
                                )}

                                {card.id === 'customScenario' && selectedId === 'customScenario' && (
                                    <CustomScenarioPanel
                                        custom={custom}
                                        customPreset={customPreset}
                                        sections={customSections}
                                        onLoadPreset={id => this.loadCustomPreset(id)}
                                        onSetField={(field, val) => this.setCustomField(field, val)}
                                        onSetResource={(name, val) => this.setCustomResource(name, val)}
                                        onSetBuildingSize={(name, val) => this.setCustomBuildingSize(name, val)}
                                        onSetBuildingUpgrade={(name, idx) => this.setCustomBuildingUpgrade(name, idx)}
                                        onToggleResearch={name => this.toggleCustomResearch(name)}
                                        onSetArmyUnit={(name, val) => this.setCustomArmyUnit(name, val)}
                                        onToggleEvent={name => this.toggleCustomEvent(name)}
                                        onToggleSection={s => this.toggleCustomSection(s)}
                                    />
                                )}
                            </Grid>
                        ))}
                    </Grid>

                    <Box sx={{ textAlign: 'center' }}>
                        <Button
                            variant="contained"
                            size="large"
                            onClick={() => this.props.onStart(this.buildFinalConfig())}
                            sx={{
                                backgroundColor: '#8b6914', color: '#fff8e8', fontFamily: 'serif',
                                fontSize: '16px', letterSpacing: '0.05em', padding: '10px 48px',
                                '&:hover': { backgroundColor: '#a07820' },
                            }}
                        >
                            Begin
                        </Button>
                    </Box>
                </Box>
            </Box>
        );
    }
}

// ─── DifficultyPanel ─────────────────────────────────────────────────────────

function DifficultyPanel({ difficulty, activePreset, difficultyOpen, onToggleDifficulty, onApplyPreset, onSetField }) {
    const lim = DIFFICULTY_SLIDER_LIMITS;
    return (
        <Box sx={{ marginTop: '8px', padding: '16px 18px', backgroundColor: '#f0ebe0', border: '1px solid #c8b880', borderRadius: '3px' }}>

            {/* Terrain — always visible */}
            <Typography sx={{ fontSize: '13px', fontWeight: 'bold', color: '#3d2b00', marginBottom: '8px' }}>
                Settlement Terrain
            </Typography>
            <TerrainSelector terrain={difficulty.playerTerrain} onSelect={id => onSetField('playerTerrain', id)} />

            <Divider sx={{ borderColor: '#d8cfa8', margin: '14px 0 10px' }} />

            {/* Difficulty presets — always visible */}
            <Typography sx={{ fontSize: '13px', fontWeight: 'bold', color: '#3d2b00', marginBottom: '8px' }}>
                Difficulty
            </Typography>
            <Box sx={{ display: 'flex', gap: '8px', marginBottom: '4px' }}>
                {Object.values(DIFFICULTY_PRESETS).map(preset => (
                    <Box key={preset.id} sx={{ flex: 1 }}>
                        <Button
                            variant={activePreset === preset.id ? 'contained' : 'outlined'}
                            size="small" fullWidth
                            onClick={e => { e.stopPropagation(); onApplyPreset(preset.id); }}
                            sx={{
                                borderColor: '#8b6914',
                                color: activePreset === preset.id ? '#fff8e8' : '#6b5020',
                                backgroundColor: activePreset === preset.id ? '#8b6914' : 'transparent',
                                fontSize: '12px', fontWeight: activePreset === preset.id ? 'bold' : 'normal',
                                '&:hover': { backgroundColor: activePreset === preset.id ? '#a07820' : '#fff8e8', borderColor: '#a07820' },
                            }}
                        >
                            {preset.label}
                        </Button>
                        <Typography sx={{ fontSize: '11px', color: '#888', marginTop: '3px', lineHeight: 1.3 }}>
                            {preset.description}
                        </Typography>
                    </Box>
                ))}
            </Box>

            <Divider sx={{ borderColor: '#d8cfa8', margin: '12px 0 8px' }} />

            {/* Collapsible advanced sliders */}
            <CollapsibleHeader
                label="Advanced difficulty options"
                badge={activePreset ? null : 'custom'}
                open={difficultyOpen}
                onToggle={onToggleDifficulty}
            />

            {difficultyOpen && (
                <Box sx={{ marginTop: '12px' }}>
                    <DifficultySlider label="Starting gold" value={difficulty.startingTreasury}
                        min={lim.startingTreasury.min} max={lim.startingTreasury.max} step={lim.startingTreasury.step}
                        formatValue={v => `${v} gold`} onChange={v => onSetField('startingTreasury', v)} />
                    <DifficultySlider label="Event grace period" value={difficulty.eventBanUntilDay}
                        min={lim.eventBanUntilDay.min} max={lim.eventBanUntilDay.max} step={lim.eventBanUntilDay.step}
                        formatValue={v => `${v} days (${v / 12} yr${v === 12 ? '' : 's'})`}
                        onChange={v => onSetField('eventBanUntilDay', v)} hint="No events fire before this day." />
                    <DifficultySlider label="Starting labour time" value={difficulty.startingLabourTime ?? lim.startingLabourTime.default}
                        min={lim.startingLabourTime.min} max={lim.startingLabourTime.max} step={lim.startingLabourTime.step}
                        formatValue={v => `${v}`} onChange={v => onSetField('startingLabourTime', v)}
                        hint="500 = intended, 1000 = easy." />
                    <DifficultySlider label="Battle casualty death rate" value={difficulty.battleCasualtyDeathRate ?? lim.battleCasualtyDeathRate.default}
                        min={lim.battleCasualtyDeathRate.min} max={lim.battleCasualtyDeathRate.max} step={lim.battleCasualtyDeathRate.step}
                        formatValue={v => `${Math.round(v * 100)}% die`}
                        onChange={v => onSetField('battleCasualtyDeathRate', v)} hint="Fraction of casualties that are permanent deaths." />
                    <DifficultySlider label="Research rate bonus" value={difficulty.researchRateMultiplier}
                        min={lim.researchRateMultiplier.min} max={lim.researchRateMultiplier.max} step={lim.researchRateMultiplier.step}
                        formatValue={v => v === 1.0 ? 'None' : `+${Math.round((v - 1) * 100)}%`}
                        onChange={v => onSetField('researchRateMultiplier', v)} />
                    <DifficultySlider label="Productivity bonus" value={difficulty.generalProductivityBonus}
                        min={lim.generalProductivityBonus.min} max={lim.generalProductivityBonus.max} step={lim.generalProductivityBonus.step}
                        formatValue={v => v === 1.0 ? 'None' : `+${Math.round((v - 1) * 100)}%`}
                        onChange={v => onSetField('generalProductivityBonus', v)} />
                    <DifficultySlider label="Legitimacy bonus" value={difficulty.legitimacyBonus}
                        min={lim.legitimacyBonus.min} max={lim.legitimacyBonus.max} step={lim.legitimacyBonus.step}
                        formatValue={v => v === 0 ? 'None' : `+${Math.round(v * 100)}%`}
                        onChange={v => onSetField('legitimacyBonus', v)} />
                    <FormControlLabel
                        control={<Checkbox checked={difficulty.goodFirstYearHarvest ?? true}
                            onChange={e => onSetField('goodFirstYearHarvest', e.target.checked)}
                            size="small" sx={{ padding: '2px 4px', color: '#8b6914', '&.Mui-checked': { color: '#8b6914' } }} />}
                        label={<Typography sx={{ fontSize: '13px', color: '#3d2b00' }}>Decent first year harvest</Typography>}
                        sx={{ display: 'block', marginTop: '6px', marginLeft: 0 }}
                    />
                    <FormControlLabel
                        control={<Checkbox checked={difficulty.skipTraitSelection}
                            onChange={e => onSetField('skipTraitSelection', e.target.checked)}
                            size="small" sx={{ padding: '2px 4px', color: '#8b6914', '&.Mui-checked': { color: '#8b6914' } }} />}
                        label={<Typography sx={{ fontSize: '13px', color: '#3d2b00' }}>Auto-fill traits (skip trait selection on day 1)</Typography>}
                        sx={{ display: 'block', marginTop: '6px', marginLeft: 0 }}
                    />
                </Box>
            )}
        </Box>
    );
}

// ─── CustomScenarioPanel ─────────────────────────────────────────────────────

// All building definitions for the custom scenario builder.
// Each entry: { cls: BuildingClass, label, maxSize, upgrades: [{label, index}] }. The game can allow less than maxSize, see Terrain.getMaxSize()
// Using class static .name properties — no raw strings.
const CUSTOM_BUILDINGS = [
    { cls: Farm,             label: 'Farm',                    maxSize: 15, upgrades: [] },
    { cls: Housing,          label: 'Housing',                 maxSize: 15, upgrades: [
        { label: Housing.woodenHuts,  index: 0 },
        { label: Housing.brickHouses, index: 1 },
    ]},
    { cls: LumberjacksHut,   label: "Lumberjack's Hut",        maxSize: 10, upgrades: [] },
    { cls: CharcoalKiln,     label: 'Charcoal Kiln',           maxSize: 10, upgrades: [] },
    { cls: Storage,          label: 'Storage',                 maxSize: 15, upgrades: [] },
    { cls: ConstructionSite, label: 'Construction Site',       maxSize: 10, upgrades: [] },
    { cls: Library,          label: 'Library',                 maxSize: 8,  upgrades: [] },
    { cls: Toolmaker,        label: 'Toolmaker',               maxSize: 8,  upgrades: [
        { label: Toolmaker.ironBlacksmith,  index: 0 },
        { label: Toolmaker.steelBlacksmith, index: 1 },
    ]},
    { cls: WeaponMaker,      label: 'Weapon Maker',            maxSize: 8,  upgrades: [
        { label: WeaponMaker.ironBlacksmith,  index: 0 },
        { label: WeaponMaker.steelBlacksmith, index: 1 },
    ]},
    { cls: Bowyer,           label: 'Bowyer',                  maxSize: 8,  upgrades: [] },
    { cls: Brewery,          label: 'Brewery',                 maxSize: 8,  upgrades: [] },
    { cls: Apothecary,       label: 'Apothecary',              maxSize: 6,  upgrades: [] },
    { cls: Roads,            label: 'Roads',                   maxSize: 10, upgrades: [
        { label: Roads.gravelPath, index: 0 },
        { label: Roads.brickRoads, index: 1 },
    ]},
    { cls: Quarry,           label: 'Quarry',                  maxSize: 8,  upgrades: [] },
    { cls: Stonecutters,     label: "Stonecutter's Workshop",  maxSize: 8,  upgrades: [] },
    { cls: IronMine,         label: 'Iron Mine',               maxSize: 8,  upgrades: [] },
    { cls: HuntingCabin,     label: 'Hunting Cabin',           maxSize: 6,  upgrades: [] },
    { cls: Church,           label: 'Church',                  maxSize: 6,  upgrades: [] },
    { cls: Tavern,           label: 'Tavern',                  maxSize: 6,  upgrades: [] },
];

// All research items, grouped by category, using Research.tree for name lookups.
// Research.tree is the module-level reference tree — names only, never mutated.
const CUSTOM_RESEARCH_CATEGORIES = [
    { label: 'Agriculture',   items: Research.tree.agriculture  },
    { label: 'Housing',       items: Research.tree.housing      },
    { label: 'Woodcutting',   items: Research.tree.woodcutting  },
    { label: 'Charcoal',      items: Research.tree.charcoal     },
    { label: 'Brewing',       items: Research.tree.brewing      },
    { label: 'Services',      items: Research.tree.services     },
    { label: 'Health',        items: Research.tree.health       },
    { label: 'Roads',         items: Research.tree.roads        },
    { label: 'Mining',        items: Research.tree.mining       },
    { label: 'Tools',         items: Research.tree.tools        },
    { label: 'Military',      items: Research.tree.military     },
    { label: 'Productivity',  items: Research.tree.productivity },
];

// Army units: all melee + bow unit names from MilitaryUnits (no raw strings).
// Each entry: { name: string (resource .name), label: string, max: number }
const CUSTOM_ARMY_UNITS = [
    ...MilitaryUnits.meleeUnitNames.map(n => ({ name: n, label: n, max: 50 })),
    ...MilitaryUnits.bowUnitNames.map(n => ({ name: n, label: n, max: 50 })),
];

// Editable starting resources (non-military — army handled separately).
const EDITABLE_RESOURCES = [
    { key: Resources.wood.name,          label: 'Wood',           max: 2000 },
    { key: Resources.stone.name,         label: 'Stone',          max: 2000 },
    { key: Resources.iron.name,          label: 'Iron',           max: 1000 },
    { key: Resources.food.name,          label: 'Food',           max: 2000 },
    { key: Resources.coal.name,          label: 'Coal',           max: 1000 },
    { key: Resources.medicinalHerbs.name,label: 'Medicinal Herbs',max: 500  },
    { key: Resources.beer.name,          label: 'Beer',           max: 1000 },
    { key: Resources.stoneWeaponry.name, label: 'Stone Weaponry', max: 100  },
    { key: Resources.ironWeaponry.name,  label: 'Iron Weaponry',  max: 100  },
    { key: Resources.steelWeaponry.name, label: 'Steel Weaponry', max: 100  },
    { key: Resources.bows.name,          label: 'Bows',           max: 100  },
];

// Forceable events list.
const FORCEABLE_EVENTS = [
    { name: BanditRaid.name,    label: 'Bandit Raid' },
    { name: CropBlight.name,    label: 'Crop Blight' },
    { name: Pestilence.name,    label: 'Pestilence' },
    { name: WarmSpell.name,     label: 'Warm Spell' },
    { name: Blizzard.name,      label: 'Blizzard' },
    { name: NomadsArrive.name,  label: 'Nomads Arrive' },
    { name: MerchantBoom.name,  label: 'Merchant Boom' },
    { name: CourtIntrigue.name, label: 'Court Intrigue' },
];

function CustomScenarioPanel({
    custom, customPreset, sections,
    onLoadPreset, onSetField, onSetResource,
    onSetBuildingSize, onSetBuildingUpgrade,
    onToggleResearch, onSetArmyUnit,
    onToggleEvent, onToggleSection,
}) {
    const lim = DIFFICULTY_SLIDER_LIMITS;

    const PLAYTEST_PRESETS = [
        { id: 'testScenario',  label: 'Test Scenario',       description: 'Mid-game settlement, normal event rates' },
        { id: 'banditRaid',    label: 'Bandit Raid Playtest', description: 'Same but with bandit raid forced on day 1' },
    ];

    return (
        <Box sx={{ marginTop: '8px', padding: '16px 18px', backgroundColor: '#f0ebe0', border: '1px solid #c8b880', borderRadius: '3px' }}>

            {/* ── Preset loader ── */}
            <Typography sx={{ fontSize: '13px', fontWeight: 'bold', color: '#3d2b00', marginBottom: '4px' }}>
                Load Preset
            </Typography>
            <Typography sx={{ fontSize: '11px', color: '#888', marginBottom: '10px' }}>
                Presets set population, resources, buildings, research, army, and traits. Adjust individual sections below.
            </Typography>
            <Box sx={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
                {PLAYTEST_PRESETS.map(preset => (
                    <Box key={preset.id} sx={{ flex: 1 }}>
                        <Button
                            variant={customPreset === preset.id ? 'contained' : 'outlined'}
                            size="small" fullWidth
                            onClick={() => onLoadPreset(preset.id)}
                            sx={{
                                borderColor: '#8b6914',
                                color: customPreset === preset.id ? '#fff8e8' : '#6b5020',
                                backgroundColor: customPreset === preset.id ? '#8b6914' : 'transparent',
                                fontSize: '12px', fontWeight: customPreset === preset.id ? 'bold' : 'normal',
                                '&:hover': { backgroundColor: customPreset === preset.id ? '#a07820' : '#fff8e8', borderColor: '#a07820' },
                            }}
                        >
                            {preset.label}
                        </Button>
                        <Typography sx={{ fontSize: '11px', color: '#888', marginTop: '3px', lineHeight: 1.3 }}>
                            {preset.description}
                        </Typography>
                    </Box>
                ))}
            </Box>

            <Divider sx={{ borderColor: '#d8cfa8', marginBottom: '12px' }} />

            {/* ── Population & Treasury ── */}
            <CollapsibleHeader label="Population & Treasury" open={sections.popTreasury} onToggle={() => onToggleSection('popTreasury')} />
            {sections.popTreasury && (
                <Box sx={{ marginTop: '10px', marginBottom: '12px' }}>
                    <DifficultySlider label="Starting population" value={custom.startingPopulation}
                        min={10} max={200} step={5}
                        formatValue={v => `${v} people`} onChange={v => onSetField('startingPopulation', v)} />
                    <DifficultySlider label="Starting treasury" value={custom.startingTreasury}
                        min={0} max={2000} step={50}
                        formatValue={v => `${v} gold`} onChange={v => onSetField('startingTreasury', v)} />
                    <DifficultySlider label="Starting labour time" value={custom.startingLabourTime}
                        min={0} max={2000} step={100}
                        formatValue={v => `${v}`} onChange={v => onSetField('startingLabourTime', v)}
                        hint="500 = intended, 1000 = easy." />
                    <FormControlLabel
                        control={<Checkbox checked={custom.skipTraitSelection}
                            onChange={e => onSetField('skipTraitSelection', e.target.checked)}
                            size="small" sx={{ padding: '2px 4px', color: '#8b6914', '&.Mui-checked': { color: '#8b6914' } }} />}
                        label={<Typography sx={{ fontSize: '13px', color: '#3d2b00' }}>Auto-fill traits (skip trait selection on day 1)</Typography>}
                        sx={{ display: 'block', marginTop: '4px', marginLeft: 0 }}
                    />
                    <FormControlLabel
                        control={<Checkbox checked={custom.goodFirstYearHarvest}
                            onChange={e => onSetField('goodFirstYearHarvest', e.target.checked)}
                            size="small" sx={{ padding: '2px 4px', color: '#8b6914', '&.Mui-checked': { color: '#8b6914' } }} />}
                        label={<Typography sx={{ fontSize: '13px', color: '#3d2b00' }}>Decent first year harvest</Typography>}
                        sx={{ display: 'block', marginTop: '4px', marginLeft: 0 }}
                    />
                </Box>
            )}

            <Divider sx={{ borderColor: '#d8cfa8', marginBottom: '8px' }} />

            {/* ── Terrain ── */}
            <CollapsibleHeader label="Settlement Terrain" open={sections.terrain} onToggle={() => onToggleSection('terrain')} />
            {sections.terrain && (
                <Box sx={{ marginTop: '10px', marginBottom: '12px' }}>
                    <TerrainSelector terrain={custom.playerTerrain} onSelect={id => onSetField('playerTerrain', id)} />
                </Box>
            )}

            <Divider sx={{ borderColor: '#d8cfa8', marginBottom: '8px' }} />

            {/* ── Buildings ── */}
            <CollapsibleHeader label="Buildings" open={sections.buildings} onToggle={() => onToggleSection('buildings')} />
            {sections.buildings && (
                <Box sx={{ marginTop: '10px', marginBottom: '12px' }}>
                    <Typography sx={{ fontSize: '11px', color: '#888', marginBottom: '10px' }}>
                        Set building sizes. Upgrades are applied sequentially (e.g. selecting "Brick Houses" also applies "Wooden Huts").
                    </Typography>
                    {CUSTOM_BUILDINGS.map(b => {
                        // A larger size than the game allows would be reduced to that by the game, so show what it will be
                        const maxSize = Math.min(b.maxSize, new Terrains[custom.playerTerrain]().getMaxSize(b.cls));
                        const currentSize = Math.min(maxSize, custom.startingBuildingSizes[b.cls.name] ?? getStartingSize(b.cls));
                        const currentUpgrade = custom.startingBuildingUpgrades[b.cls.name] ?? -1;
                        return (
                            <Box key={b.cls.name} sx={{ marginBottom: '10px' }}>
                                <DifficultySlider
                                    label={b.label}
                                    value={currentSize}
                                    min={0} max={maxSize} step={1}
                                    formatValue={v => v === 0 ? 'None' : `Size ${v}`}
                                    onChange={v => onSetBuildingSize(b.cls.name, v)}
                                />
                                {b.upgrades.length > 0 && currentSize > 0 && (
                                    <Box sx={{ display: 'flex', gap: '6px', marginTop: '-4px', marginBottom: '4px', flexWrap: 'wrap' }}>
                                        <UpgradeButton
                                            label="No upgrade"
                                            active={currentUpgrade < 0}
                                            onClick={() => onSetBuildingUpgrade(b.cls.name, -1)}
                                        />
                                        {b.upgrades.map(u => (
                                            <UpgradeButton
                                                key={u.index}
                                                label={u.label}
                                                active={currentUpgrade >= u.index}
                                                onClick={() => onSetBuildingUpgrade(b.cls.name, u.index)}
                                            />
                                        ))}
                                    </Box>
                                )}
                            </Box>
                        );
                    })}
                </Box>
            )}

            <Divider sx={{ borderColor: '#d8cfa8', marginBottom: '8px' }} />

            {/* ── Research ── */}
            <CollapsibleHeader label="Research" open={sections.research} onToggle={() => onToggleSection('research')} />
            {sections.research && (
                <Box sx={{ marginTop: '10px', marginBottom: '12px' }}>
                    <Typography sx={{ fontSize: '11px', color: '#888', marginBottom: '10px' }}>
                        Pre-research items. Items are applied in order — dependencies are satisfied automatically if listed correctly.
                    </Typography>
                    {CUSTOM_RESEARCH_CATEGORIES.map(cat => (
                        <Box key={cat.label} sx={{ marginBottom: '8px' }}>
                            <Typography sx={{ fontSize: '12px', fontWeight: 'bold', color: '#6b5020', marginBottom: '2px' }}>
                                {cat.label}
                            </Typography>
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                {cat.items.map(item => {
                                    const checked = (custom.preResearched || []).includes(item.name);
                                    return (
                                        <Box
                                            key={item.name}
                                            onClick={() => onToggleResearch(item.name)}
                                            sx={{
                                                padding: '3px 10px',
                                                border: checked ? '2px solid #8b6914' : '1px solid #c8b880',
                                                borderRadius: '3px',
                                                backgroundColor: checked ? '#fff8e8' : '#faf6ec',
                                                cursor: 'pointer',
                                                fontSize: '12px',
                                                color: checked ? '#3d2b00' : '#6b5020',
                                                fontWeight: checked ? 'bold' : 'normal',
                                                userSelect: 'none',
                                                '&:hover': { backgroundColor: '#fff8e8', borderColor: '#a07820' },
                                            }}
                                        >
                                            {item.name}
                                        </Box>
                                    );
                                })}
                            </Box>
                        </Box>
                    ))}
                </Box>
            )}

            <Divider sx={{ borderColor: '#d8cfa8', marginBottom: '8px' }} />

            {/* ── Army ── */}
            <CollapsibleHeader label="Army" open={sections.army} onToggle={() => onToggleSection('army')} />
            {sections.army && (
                <Box sx={{ marginTop: '10px', marginBottom: '12px' }}>
                    <Typography sx={{ fontSize: '11px', color: '#888', marginBottom: '10px' }}>
                        Pre-arm soldiers. Weapon resources must also be set in Starting Resources (or come from the preset).
                    </Typography>
                    {CUSTOM_ARMY_UNITS.map(unit => (
                        <DifficultySlider
                            key={unit.name}
                            label={unit.label}
                            value={custom.startingArmy[unit.name] ?? 0}
                            min={0} max={unit.max} step={1}
                            formatValue={v => v === 0 ? 'None' : `${v} soldiers`}
                            onChange={v => onSetArmyUnit(unit.name, v)}
                        />
                    ))}
                </Box>
            )}

            <Divider sx={{ borderColor: '#d8cfa8', marginBottom: '8px' }} />

            {/* ── Starting Resources ── */}
            <CollapsibleHeader label="Starting Resources" open={sections.resources} onToggle={() => onToggleSection('resources')} />
            {sections.resources && (
                <Box sx={{ marginTop: '10px', marginBottom: '12px' }}>
                    {EDITABLE_RESOURCES.map(res => (
                        <DifficultySlider
                            key={res.key}
                            label={res.label}
                            value={custom.startingResources[res.key] ?? 0}
                            min={0} max={res.max} step={Math.max(1, Math.floor(res.max / 100))}
                            formatValue={v => `${v}`}
                            onChange={v => onSetResource(res.key, v)}
                        />
                    ))}
                </Box>
            )}

            <Divider sx={{ borderColor: '#d8cfa8', marginBottom: '8px' }} />

            {/* ── Events ── */}
            <CollapsibleHeader label="Force Events on Day 1" open={sections.events} onToggle={() => onToggleSection('events')} />
            {sections.events && (
                <Box sx={{ marginTop: '10px', marginBottom: '12px' }}>
                    <Typography sx={{ fontSize: '11px', color: '#888', marginBottom: '8px' }}>
                        These events will fire immediately on day 1 regardless of normal event timing.
                    </Typography>
                    {FORCEABLE_EVENTS.map(ev => (
                        <FormControlLabel
                            key={ev.name}
                            control={
                                <Checkbox
                                    checked={(custom.forceEventsOnDayOne || []).includes(ev.name)}
                                    onChange={() => onToggleEvent(ev.name)}
                                    size="small"
                                    sx={{ padding: '2px 4px', color: '#8b6914', '&.Mui-checked': { color: '#8b6914' } }}
                                />
                            }
                            label={<Typography sx={{ fontSize: '13px', color: '#3d2b00' }}>{ev.label}</Typography>}
                            sx={{ display: 'block', marginTop: '2px', marginLeft: 0 }}
                        />
                    ))}
                    <Box sx={{ marginTop: '10px' }}>
                        <DifficultySlider
                            label="Bandit raid ban period"
                            value={custom.banditRaidBanDays ?? 24}
                            min={0} max={48} step={1}
                            formatValue={v => v === 0 ? 'No ban' : `${v} days (${(v / 12).toFixed(1)} yrs)`}
                            onChange={v => onSetField('banditRaidBanDays', v === 24 ? null : v)}
                            hint="How long before bandit raids can fire naturally. 0 = immediate."
                        />
                    </Box>
                </Box>
            )}

            <Divider sx={{ borderColor: '#d8cfa8', marginBottom: '8px' }} />

            {/* ── Difficulty Modifiers ── */}
            <CollapsibleHeader label="Difficulty Modifiers" open={sections.difficultyMods} onToggle={() => onToggleSection('difficultyMods')} />
            {sections.difficultyMods && (
                <Box sx={{ marginTop: '10px', marginBottom: '4px' }}>
                    <DifficultySlider label="Battle casualty death rate"
                        value={custom.battleCasualtyDeathRate}
                        min={0.0} max={0.8} step={0.05}
                        formatValue={v => `${Math.round(v * 100)}% die`}
                        onChange={v => onSetField('battleCasualtyDeathRate', v)}
                        hint="Fraction of battle casualties that are permanent deaths." />
                    <DifficultySlider label="Research rate bonus"
                        value={custom.researchRateMultiplier}
                        min={lim.researchRateMultiplier.min} max={2.0} step={0.05}
                        formatValue={v => v === 1.0 ? 'None' : `+${Math.round((v - 1) * 100)}%`}
                        onChange={v => onSetField('researchRateMultiplier', v)} />
                    <DifficultySlider label="Productivity bonus"
                        value={custom.generalProductivityBonus}
                        min={lim.generalProductivityBonus.min} max={1.5} step={0.05}
                        formatValue={v => v === 1.0 ? 'None' : `+${Math.round((v - 1) * 100)}%`}
                        onChange={v => onSetField('generalProductivityBonus', v)} />
                    <DifficultySlider label="Legitimacy bonus"
                        value={custom.legitimacyBonus}
                        min={lim.legitimacyBonus.min} max={0.5} step={0.01}
                        formatValue={v => v === 0 ? 'None' : `+${Math.round(v * 100)}%`}
                        onChange={v => onSetField('legitimacyBonus', v)} />
                    <DifficultySlider label="Event grace period"
                        value={custom.eventBanUntilDay ?? 0}
                        min={0} max={48} step={1}
                        formatValue={v => v === 0 ? 'None' : `${v} days (${(v / 12).toFixed(1)} yrs)`}
                        onChange={v => onSetField('eventBanUntilDay', v || null)}
                        hint="No settlement events fire before this day." />
                </Box>
            )}
        </Box>
    );
}

// ─── UpgradeButton ────────────────────────────────────────────────────────────

function UpgradeButton({ label, active, onClick }) {
    return (
        <Box
            onClick={e => { e.stopPropagation(); onClick(); }}
            sx={{
                padding: '2px 10px',
                border: active ? '2px solid #8b6914' : '1px solid #c8b880',
                borderRadius: '3px',
                backgroundColor: active ? '#fff8e8' : '#faf6ec',
                cursor: 'pointer',
                fontSize: '12px',
                color: active ? '#3d2b00' : '#6b5020',
                fontWeight: active ? 'bold' : 'normal',
                userSelect: 'none',
                '&:hover': { backgroundColor: '#fff8e8', borderColor: '#a07820' },
            }}
        >
            {label}
        </Box>
    );
}

// ─── CollapsibleHeader ────────────────────────────────────────────────────────

function CollapsibleHeader({ label, badge, open, onToggle }) {
    return (
        <Box
            onClick={onToggle}
            sx={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                cursor: 'pointer', userSelect: 'none', padding: '4px 0',
                '&:hover': { opacity: 0.8 },
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Typography sx={{ fontSize: '13px', fontWeight: 'bold', color: '#3d2b00' }}>
                    {label}
                </Typography>
                {badge && (
                    <Box sx={{
                        fontSize: '11px', color: '#6b5020', backgroundColor: '#e8dfc0',
                        border: '1px solid #c8b880', borderRadius: '3px', padding: '1px 6px',
                    }}>
                        {badge}
                    </Box>
                )}
            </Box>
            <Typography sx={{ fontSize: '13px', color: '#8b6914', fontWeight: 'bold' }}>
                {open ? '▲' : '▼'}
            </Typography>
        </Box>
    );
}

// ─── DifficultySlider ─────────────────────────────────────────────────────────

function DifficultySlider({ label, value, min, max, step, formatValue, onChange, hint }) {
    return (
        <Box sx={{ marginBottom: '12px' }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '2px' }}>
                <Typography sx={{ fontSize: '13px', color: '#3d2b00' }}>{label}</Typography>
                <Typography sx={{ fontSize: '13px', color: '#6b5020', fontWeight: 'bold', minWidth: '80px', textAlign: 'right' }}>
                    {formatValue(value)}
                </Typography>
            </Box>
            <Slider
                value={value}
                min={min} max={max} step={step}
                onChange={(_, v) => onChange(v)}
                size="small"
                sx={{
                    color: '#8b6914', padding: '6px 0',
                    '& .MuiSlider-thumb': { width: 14, height: 14 },
                    '& .MuiSlider-rail': { backgroundColor: '#d8cfa8' },
                }}
            />
            {hint && (
                <Typography sx={{ fontSize: '11px', color: '#888', marginTop: '-4px' }}>{hint}</Typography>
            )}
        </Box>
    );
}

// ─── TerrainSelector ─────────────────────────────────────────────────────────

function TerrainSelector({ terrain, onSelect }) {
    return (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {TERRAIN_OPTIONS.map(opt => (
                <Box
                    key={opt.id}
                    onClick={() => onSelect(opt.id)}
                    title={opt.description}
                    sx={{
                        padding: '6px 14px',
                        border: terrain === opt.id ? '2px solid #8b6914' : '1px solid #c8b880',
                        borderRadius: '3px',
                        backgroundColor: terrain === opt.id ? '#fff8e8' : '#faf6ec',
                        cursor: 'pointer',
                        fontSize: '13px',
                        color: terrain === opt.id ? '#3d2b00' : '#6b5020',
                        fontWeight: terrain === opt.id ? 'bold' : 'normal',
                        transition: 'all 0.12s',
                        '&:hover': { backgroundColor: '#fff8e8', borderColor: '#a07820' },
                    }}
                >
                    {opt.label}
                </Box>
            ))}
        </Box>
    );
}

export default ScenarioSelectUI;