/**
 * research.test.js
 *
 * Research belongs to a faction: all its settlements pay for it and all of them benefit.
 */

import Game from '../game';
import { makeVillage, nextDay, setUpEnvironment, setValue } from './resourceTestHelpers';
import { createResearchTree, Research } from './research';
import { BogIronPit, CoalMine, CoalPit, Housing, IronMine, PeatBog } from './building';
import { Resources } from './resource';

setUpEnvironment();

const researchStorage = settlement => settlement.resourceStorages.find(s => s.resource === Resources.research);
const setResearch = (settlement, amount) => setValue(researchStorage(settlement).amount, amount);
const getFaction = game => game.playerCharacter.faction;
const allItems = faction => Object.values(faction.researchTree).flat();
/** The player also leads the second settlement */
function makeLargeFaction() {
    const village = makeVillage();
    village.game.settlements[1].setLeader(village.game.playerCharacter);
    return village;
}

/** Everything that research can change about the buildings of a settlement. Productivity without the health etc. of the people. */
const describeBuildings = settlement => settlement.getBuildings().map(b => ({
    name: b.name,
    unlocked: b.unlocked,
    upgrades: b.upgrades.map(upgrade => upgrade.unlocked),
    maxSize: b.size.max ? b.size.max.currentValue : Infinity,
    bonuses: b.productivity ? [b.productivity, b.efficiency].map(v => v.modifiers.map(modifier => modifier.name)) : [],
}));
const describeSettlement = settlement => JSON.stringify([
    describeBuildings(settlement), settlement.generalProductivity.modifiers.map(modifier => modifier.name),
]);

describe('Researching', () => {
    test('costs research points, once', () => {
        const { game, settlement } = makeVillage();
        const faction = getFaction(game);
        const [item] = faction.researchTree.agriculture;
        setResearch(settlement, item.researchCost + 5);
        const before = describeSettlement(settlement);
        faction.activateResearch(item);
        expect(item.researched).toBe(true);
        expect(faction.getTotalResearch()).toBeCloseTo(5);

        setResearch(settlement, 1000);
        const after = describeSettlement(settlement);
        expect(after).not.toBe(before);
        expect(faction.canResearch(item)).toBe(false);
        faction.activateResearch(item);
        expect(faction.getTotalResearch()).toBe(1000);
        expect(describeSettlement(settlement)).toBe(after);
    });

    test('exactly enough points is enough, slightly less does nothing', () => {
        const { game, settlement } = makeVillage();
        const faction = getFaction(game);
        const [item] = faction.researchTree.housing;
        setResearch(settlement, item.researchCost - 0.1);
        const before = describeSettlement(settlement);
        expect(faction.canResearch(item)).toBe(false);
        faction.activateResearch(item);
        expect(item.researched).toBe(false);
        expect(faction.getTotalResearch()).toBeCloseTo(item.researchCost - 0.1);
        expect(describeSettlement(settlement)).toBe(before);
        setResearch(settlement, item.researchCost);
        expect(faction.canResearch(item)).toBe(true);
    });

    test('has to be done in order within a category', () => {
        const { game, settlement } = makeVillage();
        const faction = getFaction(game);
        Object.values(faction.researchTree).forEach(items => items.forEach((item, i) => {
            setResearch(settlement, 1e6);
            items.slice(i + 1).forEach(later => {
                faction.activateResearch(later);
                expect([later.name, later.researched]).toEqual([later.name, false]);
            });
            faction.activateResearch(item);
            expect([item.name, item.researched]).toEqual([item.name, true]);
        }));
    });
});

describe('Research that does nothing for your settlements says so', () => {
    const effectsOf = (game, name) => {
        const faction = getFaction(game);
        return allItems(faction).find(item => item.name === name).getEffectList(faction.settlements);
    };

    test('Surface Mining in the Woodlands, where there is no place for either pit', () => {
        const { game } = makeVillage({ terrain: 'Woodlands' });
        expect(effectsOf(game, 'Surface Mining')).toEqual([
            `Unlock ${BogIronPit.name} (does nothing: Village 1 can't have a ${BogIronPit.name})`,
            `Unlock ${CoalPit.name} (does nothing: Village 1 can't have a ${CoalPit.name})`,
        ]);
    });

    test('only for the effects that do nothing, and only for settlements of the faction', () => {
        const { game } = makeVillage({ terrain: 'Marshlands' });
        expect(effectsOf(game, 'Surface Mining')).toEqual([
            `Unlock ${BogIronPit.name}`,
            `Unlock ${CoalPit.name} (does nothing: Village 1 can't have a ${CoalPit.name})`,
        ]);
        game.settlements[1].setLeader(game.playerCharacter); // Farmlands, which has a coal pit
        expect(effectsOf(game, 'Surface Mining')).toEqual([`Unlock ${BogIronPit.name}`, `Unlock ${CoalPit.name}`]);
    });

    test('a building that is already unlocked', () => {
        const { game, settlement } = makeVillage();
        settlement.getBuildingByName(IronMine.name).unlocked = true;
        expect(effectsOf(game, 'Deep Mining')[0]).toBe(`Unlock ${IronMine.name} (does nothing: Village 1 already has a ${IronMine.name})`);
    });

    test('once researched, nothing is added', () => {
        const { game } = makeVillage({ terrain: 'Woodlands' });
        const item = allItems(getFaction(game)).find(({ name }) => name === 'Surface Mining');
        item.researched = true;
        expect(effectsOf(game, 'Surface Mining')).toEqual([`Unlock ${BogIronPit.name}`, `Unlock ${CoalPit.name}`]);
    });
});

describe('The research tree', () => {
    test('has unique names, a cost for everything, and costs never go down within a category', () => {
        const tree = createResearchTree();
        const names = Object.values(tree).flat().map(item => item.name);
        expect(new Set(names).size).toBe(names.length);
        Object.values(tree).forEach(items => items.forEach((item, i) => {
            expect(item.researchCost).toBeGreaterThan(0);
            expect(item.researchCost).toBeGreaterThanOrEqual(i === 0 ? 0 : items[i - 1].researchCost);
            expect(item.getEffectList()).toHaveLength(item.researchBonuses.length);
            expect(item.researchBonuses.length).toBeGreaterThan(0);
        }));
    });

    // Surface mining is for pits that only exist on some terrains, see the question in settlement/knowledge.md
    test.each(['Marshlands', 'Farmlands'])('everything in it does something in %s, and in the end everything is unlocked', terrain => {
        const { game, settlement } = makeVillage({ terrain });
        const faction = getFaction(game);
        // With the values, so that a bonus of 0% doesn't count
        const getNumbers = () => JSON.stringify([
            settlement.generalProductivity.currentValue,
            ...describeBuildings(settlement).map(({ bonuses, ...building }) => building),
            ...settlement.resourceBuildings.map(b => [b.productivity.currentValue, b.efficiency.currentValue]),
        ]);
        allItems(faction).forEach(item => {
            setResearch(settlement, 1e6);
            const before = getNumbers();
            faction.activateResearch(item);
            expect([item.name, getNumbers() !== before]).toEqual([item.name, true]);
        });
        settlement.getBuildings().forEach(b => {
            expect([b.name, b.unlocked]).toEqual([b.name, true]);
            b.upgrades.forEach(upgrade => expect([upgrade.name, upgrade.unlocked]).toEqual([upgrade.name, true]));
        });
    });

    test('productivity research never makes anything less productive', () => {
        const { game, settlement } = makeVillage();
        const faction = getFaction(game);
        const getProductivity = () => settlement.resourceBuildings.map(b => b.productivity.currentValue);
        const start = getProductivity();
        allItems(faction).forEach(item => {
            const before = getProductivity();
            setResearch(settlement, 1e6);
            faction.activateResearch(item);
            getProductivity().forEach((productivity, i) => expect(productivity).toBeGreaterThanOrEqual(before[i]));
        });
        getProductivity().forEach((productivity, i) => expect(productivity).toBeGreaterThan(start[i]));
    });

    test('is separate for each game, and for each faction', () => {
        const { game, settlement } = makeVillage();
        const other = makeVillage();
        const isResearched = tree => Object.values(tree).flat().some(item => item.researched);
        allItems(getFaction(game)).forEach(item => {
            setResearch(settlement, 1e6);
            getFaction(game).activateResearch(item);
        });
        expect(isResearched(getFaction(game).researchTree)).toBe(true);
        expect(isResearched(Research.tree)).toBe(false);
        expect(isResearched(getFaction(other.game).researchTree)).toBe(false);
        expect(isResearched(game.npcCharacter.faction.researchTree)).toBe(false);
        expect(describeSettlement(other.settlement)).toBe(describeSettlement(makeVillage().settlement));
    });
});

test('the effects of research are named after the research, so that the tooltip tells them apart', () => {
    // Seen in a play test: two lines "GeneralProductivity bonus" in the tooltip of productivity
    const { game, settlement } = makeVillage();
    const faction = getFaction(game);
    setResearch(settlement, 1e4);
    faction.researchTree.productivity.forEach(item => faction.activateResearch(item));
    const names = settlement.generalProductivity.modifiers.map(modifier => modifier.name).filter(name => /research/.test(name));
    expect(names).toEqual(['productivity bonus from research Basic Administration', 'productivity bonus from research Productivity Incentives',
        'productivity bonus from research Record Keeping']);
});

describe('A faction with two settlements', () => {
    test('shares the costs in proportion to what each has, and both benefit', () => {
        const { game } = makeLargeFaction();
        const faction = getFaction(game);
        const [item] = faction.researchTree.productivity;
        const [first, second] = game.settlements;
        setResearch(first, 3 * item.researchCost);
        setResearch(second, item.researchCost);
        expect(faction.getTotalResearch()).toBe(4 * item.researchCost);
        const before = game.settlements.map(s => s.generalProductivity.currentValue);
        faction.activateResearch(item);
        expect(researchStorage(first).amount.baseValue).toBeCloseTo(2.25 * item.researchCost);
        expect(researchStorage(second).amount.baseValue).toBeCloseTo(0.75 * item.researchCost);
        game.settlements.forEach((s, i) => expect(s.generalProductivity.currentValue).toBeGreaterThan(before[i]));
    });

    test('can afford together what neither can afford alone', () => {
        const { game } = makeLargeFaction();
        const faction = getFaction(game);
        const [item] = faction.researchTree.agriculture;
        game.settlements.forEach(s => setResearch(s, 0.6 * item.researchCost));
        faction.activateResearch(item);
        expect(item.researched).toBe(true);
        expect(faction.getTotalResearch()).toBeCloseTo(0.2 * item.researchCost);
        game.settlements.forEach(s => expect(researchStorage(s).amount.baseValue).toBeGreaterThanOrEqual(0));
    });
});

test('the NPC researches the cheapest thing it can, once a year, without helping the player', () => {
    const village = makeVillage({ population: 30, stock: { food: 400, coal: 200 } });
    const { game, settlement } = village;
    const npc = game.npcCharacter.faction;
    setResearch(game.settlements[1], 1e6);
    const researched = faction => allItems(faction).filter(item => item.researched);
    const before = describeSettlement(game.settlements[1]);
    for (let year = 1; year <= 2; year++) {
        const cheapest = Math.min(...allItems(npc).filter(item => npc.canResearch(item)).map(item => item.researchCost));
        const old = researched(npc);
        for (let day = 1; day <= 12; day++) {
            expect(researched(npc)).toHaveLength(year - 1);
            nextDay(village);
        }
        const [item, ...others] = researched(npc).filter(i => !old.includes(i));
        expect(others).toEqual([]);
        expect(item.researchCost).toBe(cheapest);
    }
    expect(describeSettlement(game.settlements[1])).not.toBe(before);
    expect(researched(getFaction(game))).toEqual([]);
    expect(allItems({ researchTree: settlement.research }).filter(item => item.researched)).toEqual([]);
});

test('after a rebellion in the NPC settlement, the NPC research is done for the faction of the new leader', () => {
    const village = makeVillage({ population: 30, stock: { food: 400, coal: 200 } });
    const npcSettlement = village.game.settlements[1];
    const oldFaction = npcSettlement.leader.faction;
    npcSettlement.rebel();
    const rebels = npcSettlement.leader.faction;
    expect(rebels).not.toBe(oldFaction);
    setResearch(npcSettlement, 1e6);
    const countResearched = faction => allItems(faction).filter(item => item.researched).length;
    for (let day = 1; day <= 12; day++) nextDay(village);
    expect(countResearched(rebels)).toBe(1);
    expect(countResearched(oldFaction)).toBe(0);
});

test('the mines and pits that research can unlock are the ones that exist', () => {
    // Deep mining unlocks the coal mine everywhere, the others only exist on their own terrain
    const pits = [BogIronPit, CoalPit, PeatBog, CoalMine].map(type => type.name);
    const getPits = playerTerrain => new Game({ id: 'test', playerTerrain }).settlements[0].getBuildings()
        .map(b => b.name).filter(name => pits.includes(name));
    expect(getPits('Marshlands').sort()).toEqual([BogIronPit.name, CoalMine.name, PeatBog.name].sort());
    expect(getPits('Farmlands').sort()).toEqual([CoalMine.name, CoalPit.name].sort());
    expect(getPits('Woodlands')).toEqual([CoalMine.name]);
});

describe('A settlement that changes faction', () => {
    const researchAll = (faction, settlement, items) => items.forEach(item => {
        setResearch(settlement, 1e6);
        faction.activateResearch(item);
    });
    const researchedNames = tree => Object.values(tree).flat().filter(item => item.researched).map(({ name }) => name);
    // The modifiers of research, and what it unlocked. The leader's traits change too, so not everything stays the same.
    const researchBonusNames = new Set(allItems({ researchTree: createResearchTree() }).flatMap(item => item.researchBonuses.map(({ name }) => name)));
    const describeResearch = settlement => JSON.stringify([
        settlement.getBuildings().map(b => [b.unlocked, b.upgrades.map(upgrade => upgrade.unlocked), b.size.max ? b.size.max.currentValue : null]),
        [settlement.generalProductivity, ...settlement.resourceBuildings.flatMap(b => [b.productivity, b.efficiency])]
            .flatMap(variable => variable.modifiers.map(({ name }) => name).filter(name => researchBonusNames.has(name)).sort()),
    ]);

    test('after a rebellion, the rebels know what the faction that they left knows, and the settlement stays the same', () => {
        const { game, settlement } = makeVillage();
        const faction = getFaction(game);
        researchAll(faction, settlement, [...faction.researchTree.agriculture.slice(0, 2), faction.researchTree.productivity[0]]);
        const before = describeResearch(settlement);
        settlement.rebel();
        const rebels = settlement.leader.faction;
        expect(rebels).not.toBe(faction);
        expect(researchedNames(rebels.researchTree)).toEqual(researchedNames(faction.researchTree));
        expect(researchedNames(settlement.research)).toEqual(researchedNames(faction.researchTree));
        expect(describeResearch(settlement)).toBe(before); // Nothing twice, and nothing lost
        expect(researchedNames(faction.researchTree)).toHaveLength(3); // The old faction keeps it too
    });

    test('a settlement that joins a faction gets all its research, once', () => {
        const { game, settlement } = makeVillage();
        const faction = getFaction(game);
        const npcSettlement = game.settlements[1];
        researchAll(faction, settlement, faction.researchTree.agriculture.slice(0, 2));
        const farm = npcSettlement.resourceBuildings.find(({ name }) => name === 'farm');
        const before = farm.productivity.modifiers.length;
        npcSettlement.setLeader(game.playerCharacter);
        expect(researchedNames(npcSettlement.research)).toEqual(researchedNames(faction.researchTree));
        expect(farm.productivity.modifiers.length).toBe(before + 2);
        researchAll(faction, settlement, [faction.researchTree.agriculture[2]]);
        expect(farm.productivity.modifiers.length).toBe(before + 3);
    });

    test('research that only the settlement has is learnt by the faction for free, and shared with its other settlements, once', () => {
        const { game, settlement } = makeVillage();
        const npc = game.npcCharacter.faction;
        const npcSettlement = game.settlements[1];
        researchAll(npc, npcSettlement, npc.researchTree.agriculture.slice(0, 2));
        const faction = getFaction(game);
        researchAll(faction, settlement, [faction.researchTree.productivity[0]]); // Only the faction has this one
        const npcBefore = describeResearch(npcSettlement);
        const farm = settlement.resourceBuildings.find(({ name }) => name === 'farm');
        const farmBefore = farm.productivity.modifiers.length;
        const researchBefore = faction.getTotalResearch();
        npcSettlement.setLeader(game.playerCharacter);
        const all = ['Larger Plough', 'Selective Breeding', 'Basic Administration'];
        expect(researchedNames(faction.researchTree).sort()).toEqual(all.sort());
        expect(faction.getTotalResearch()).toBe(researchBefore + npcSettlement.resourceStorages.find(({ resource }) => resource.name === 'research').amount.baseValue); // Free
        expect(researchedNames(settlement.research).sort()).toEqual(all.sort());
        expect(researchedNames(npcSettlement.research).sort()).toEqual(all.sort());
        expect(farm.productivity.modifiers.length).toBe(farmBefore + 2); // Once each
        expect(describeResearch(npcSettlement)).not.toBe(npcBefore); // It got the administration
        // Can't be researched again, so nothing is applied twice
        const settlementsNow = [settlement, npcSettlement].map(describeResearch);
        expect(faction.canResearch(faction.researchTree.agriculture[0])).toBe(false);
        faction.learnResearchOf(npcSettlement);
        faction.settlements.forEach(member => faction.shareResearch(member));
        expect([settlement, npcSettlement].map(describeResearch)).toEqual(settlementsNow);
    });
});

describe('Build and research texts say what the workers of a building need (open question 44)', () => {
    const { Brewery, Tavern, Toolmaker, Farm } = require('./building');
    const { roundNumber } = require('../utils');
    const effectsOf = (game, name) => {
        const faction = getFaction(game);
        return allItems(faction).find(item => item.name === name).getEffectList(faction.settlements);
    };
    /** "0.3 food" per worker, the same as the tooltip of a working building says */
    const need = (building, resource, multiplier, output = building.outputResource) =>
        `${roundNumber(multiplier * output.productionRatio * building.productivity.currentValue / building.efficiency.currentValue, 3)} ${resource.name}`;

    test('the tavern needs food and beer, the brewery food, in research and build texts', () => {
        const { game, settlement } = makeVillage();
        const tavern = settlement.getBuildingByName(Tavern.name);
        const brewery = settlement.getBuildingByName(Brewery.name);
        const productivity = building => roundNumber(building.productivity.currentValue, 2);
        const tavernNeeds = `Each worker needs ${need(tavern, Resources.food, 0.1)} and ${need(tavern, Resources.beer, 0.1)} a day (at today's productivity, ${productivity(tavern)})`;
        const breweryNeeds = `Each worker needs ${need(brewery, Resources.food, 0.2)} a day (at today's productivity, ${productivity(brewery)})`;
        expect(effectsOf(game, 'Tavern')).toEqual([`Unlock ${Tavern.name}. ${tavernNeeds}`]);
        expect(effectsOf(game, 'Brewing')).toEqual([`Unlock ${Brewery.name}. ${breweryNeeds}`]);
        expect(tavern.getBuildText(settlement.resourceStorages)).toContain(`\n${tavernNeeds}`);
        expect(brewery.getBuildText(settlement.resourceStorages)).toContain(`\n${breweryNeeds}`);
        // A building that needs nothing says nothing about it
        expect(settlement.getBuildingByName(Farm.name).getBuildText(settlement.resourceStorages).join('')).not.toMatch(/Each worker/);
    });

    test('what a working building needs per worker, in its tooltip, is the same number', () => {
        const { settlement } = makeVillage();
        const brewery = settlement.getBuildingByName(Brewery.name);
        brewery.forceNewSize(1);
        brewery.setNewFilledJobs(2);
        const [{ amount }] = brewery.getInputsPerWorker();
        const perWorker = brewery.workerProduction.currentValue / brewery.filledJobs.currentValue;
        expect(amount).toBeCloseTo(0.2 * perWorker / brewery.efficiency.currentValue);
    });

    test('an upgrade that changes the inputs says what they will be, in research and upgrade texts', () => {
        const { game, settlement } = makeVillage();
        const toolmaker = settlement.getBuildingByName(Toolmaker.name);
        const upgrade = toolmaker.upgrades[0];
        const needs = `Each worker will need ${need(toolmaker, Resources.iron, 0.05, Resources.ironTools)} and ${need(toolmaker, Resources.coal, 0.1, Resources.ironTools)} and ${need(toolmaker, Resources.wood, 0.05, Resources.ironTools)} a day`;
        expect(effectsOf(game, 'Iron Tools')[0].startsWith(`Unlock the upgrade of the ${Toolmaker.name} to ${upgrade.name}. ${needs} (at today's productivity`)).toBe(true);
        expect(toolmaker.getUpgradeText(settlement.resourceStorages).join('\n')).toContain(needs);
    });

    test('an upgrade is named after the building as the player sees it, after an earlier upgrade (play test round 3)', () => {
        const { game, settlement } = makeVillage();
        const housing = settlement.getBuildingByName(Housing.name);
        housing.upgrade(settlement.resourceStorages, true);
        expect(effectsOf(game, 'Brick Houses')[0]).toBe('Unlock the upgrade of the Wooden Huts to Brick Houses');
    });
});
