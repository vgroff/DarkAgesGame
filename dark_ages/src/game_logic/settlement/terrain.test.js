/**
 * terrain.test.js
 *
 * What the terrain does to a settlement, and whether that is what the player is told when choosing one.
 */

import { TERRAIN_OPTIONS } from '../scenarios';
import { Apothecary, BogIronPit, CoalMine, CoalPit, ConstructionSite, Farm, HuntingCabin, IronMine, LumberjacksHut, PeatBog } from './building';
import { makeVillage, setUpEnvironment } from './resourceTestHelpers';
import { Mountains } from './terrain';
import { SpecificBuildingChangeSizeBonus, UnlockBuildingBonus } from './bonus';

setUpEnvironment();

const makeSettlement = terrain => makeVillage({ terrain }).settlement;
/** How good a place is for a building, compared to a place without any terrain */
const compare = (settlement, type) => {
    const getProductivity = s => s.getBuildingByName(type.name).productivity.currentValue / s.generalProductivity.currentValue;
    return getProductivity(settlement) / getProductivity(makeSettlement('NoTerrain'));
};
const getMaxSize = (settlement, type) => settlement.getBuildingByName(type.name).size.max.currentValue;

// What the descriptions in TERRAIN_OPTIONS promise
const PROMISES = {
    Marshlands: { better: [Apothecary], worse: [Farm, ConstructionSite], available: [BogIronPit, PeatBog] },
    Farmlands: { better: [Farm], worse: [Apothecary, LumberjacksHut], available: [CoalPit] },
    Woodlands: { better: [LumberjacksHut, Apothecary, HuntingCabin], worse: [Farm, ConstructionSite], available: [] },
    Mountains: { better: [CoalMine, IronMine], worse: [Farm, ConstructionSite], available: [CoalMine] },
};

test('every terrain that the player can choose is tested here', () => {
    expect(TERRAIN_OPTIONS.map(option => option.id).sort()).toEqual(Object.keys(PROMISES).sort());
});

describe.each(Object.entries(PROMISES))('%s', (terrain, { better, worse, available }) => {
    test('keeps the promises of its description', () => {
        const settlement = makeSettlement(terrain);
        better.forEach(type => expect([type.name, compare(settlement, type) > 1.01]).toEqual([type.name, true]));
        worse.forEach(type => expect([type.name, compare(settlement, type) < 0.99]).toEqual([type.name, true]));
        available.forEach(type => expect(settlement.getBuildingByName(type.name)).toBeTruthy());
    });

    test('lists each of its effects', () => {
        const effects = makeSettlement(terrain).terrain.getEffectList();
        [...better, ...worse, ...available].forEach(type => expect(effects.join('\n')).toContain(type.name));
        effects.forEach(text => expect(text).not.toMatch(/undefined|NaN/));
    });
});

test('special mines and pits only exist on their own terrain', () => {
    const special = [BogIronPit, PeatBog, CoalPit];
    const getSpecial = terrain => special.filter(type => makeSettlement(terrain).getBuildingByName(type.name));
    expect(getSpecial('Marshlands')).toEqual([BogIronPit, PeatBog]);
    expect(getSpecial('Farmlands')).toEqual([CoalPit]);
    expect(getSpecial('Woodlands')).toEqual([]);
    expect(getSpecial('Mountains')).toEqual([]);
});

test('some terrains have room for more', () => {
    const plain = makeSettlement('NoTerrain');
    expect(getMaxSize(makeSettlement('Woodlands'), HuntingCabin)).toBeGreaterThan(getMaxSize(plain, HuntingCabin));
    ['Mountains', 'Marshlands'].forEach(terrain =>
        expect(getMaxSize(makeSettlement(terrain), CoalMine)).toBeGreaterThan(getMaxSize(plain, CoalMine)));
});

test('a mine that comes with the terrain can be worked in from the first day', () => {
    const coalMine = makeSettlement('Mountains').getBuildings().find(b => b.name === CoalMine.name && b.size.currentValue > 0);
    expect(coalMine.unlocked).toBe(true);
    const peatBog = makeSettlement('Marshlands').getBuildingByName(PeatBog.name);
    [coalMine, peatBog].forEach(building => {
        building.setNewFilledJobs(1);
        expect(building.totalProduction.currentValue).toBeGreaterThan(0);
    });
});

describe('the two coal mines of the Mountains', () => {
    // Every settlement has a coal mine, and the Mountains add another. Both stay (decided 2026-12-17), each with its own id
    const getMines = settlement => settlement.getBuildings().filter(building => building.name === CoalMine.name);

    test('each has its own id, by which it can be found', () => {
        const settlement = makeSettlement('Mountains');
        const mines = getMines(settlement);
        expect(mines.map(({ id }) => id)).toEqual([CoalMine.name, Mountains.coalMineId]);
        expect(mines.map(({ size }) => size.currentValue)).toEqual([0, 1]);
        mines.forEach(mine => expect(settlement.getBuildingById(mine.id)).toBe(mine));
    });
    test('the terrain\'s one is called "Mountain coal mine" on the screen, also its production (open question 33)', () => {
        const [normal, ofTheTerrain] = getMines(makeSettlement('Mountains'));
        expect([normal.displayName, ofTheTerrain.displayName]).toEqual([CoalMine.name, 'Mountain coal mine']);
        expect(ofTheTerrain.totalProduction.name).toBe('Mountain coal mine production');
        expect(new Mountains().bonuses[0].getEffectText()).toBe('Add Mountain coal mine size 1 to the settlement');
    });
    test('a building whose id is already there is refused', () => {
        const settlement = makeSettlement('Mountains');
        expect(() => settlement.addBuilding(new CoalMine({ resourceStorages: settlement.resourceStorages, productivityModifiers: [] }))).toThrow(/already/);
    });
    test('a change of size changes only the one it is for', () => {
        const settlement = makeSettlement('Mountains');
        settlement.activateBonus(new SpecificBuildingChangeSizeBonus({ building: Mountains.coalMineId, amount: 2 }));
        expect(getMines(settlement).map(({ size }) => size.currentValue)).toEqual([0, 3]);
    });
    test('effects on coal mines are on both', () => {
        const settlement = makeSettlement('Mountains');
        const [normal, ofTheTerrain] = getMines(settlement);
        settlement.activateBonus(new UnlockBuildingBonus({ building: CoalMine.name }));
        expect([normal.unlocked, ofTheTerrain.unlocked]).toEqual([true, true]);
        expect(normal.size.max.currentValue).toBe(ofTheTerrain.size.max.currentValue);
        expect(normal.productivity.modifiers.map(({ name }) => name)).toEqual(ofTheTerrain.productivity.modifiers.map(({ name }) => name));
    });
    test('a scenario can set the size of each, and their workers', () => {
        const { settlement } = makeVillage({ terrain: 'Mountains', sizes: { [CoalMine.name]: 2, [Mountains.coalMineId]: 4 }, workers: { [Mountains.coalMineId]: 3 } });
        expect(getMines(settlement).map(({ size }) => size.currentValue)).toEqual([2, 4]);
        expect(getMines(settlement).map(({ filledJobs }) => filledJobs.currentValue)).toEqual([0, 3]);
    });
});
