/**
 * terrain.test.js
 *
 * What the terrain does to a settlement, and whether that is what the player is told when choosing one.
 */

import { TERRAIN_OPTIONS } from '../scenarios';
import { Apothecary, BogIronPit, CoalMine, CoalPit, ConstructionSite, Farm, HuntingCabin, IronMine, LumberjacksHut, PeatBog } from './building';
import { knownBug, makeVillage, setUpEnvironment } from './resourceTestHelpers';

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

knownBug('Marshlands are good for lumber, as the description says', () => {
    // That bonus was removed when the terrains were rebalanced, but the description stayed
    expect(TERRAIN_OPTIONS.find(option => option.id === 'Marshlands').description).toMatch(/lumber/);
    expect(compare(makeSettlement('Marshlands'), LumberjacksHut)).toBeGreaterThan(1.01);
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
