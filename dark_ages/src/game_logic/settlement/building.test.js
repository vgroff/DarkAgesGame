/**
 * building.test.js
 *
 * Upgrading and downgrading buildings, and the buttons that do it.
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Game from '../game';
import { Housing, HuntingCabin, Storage, Toolmaker, WeaponMaker, BuildingComponent } from './building';
import { playerActions } from '../playerActions';
import { roundNumber } from '../utils';
import { Resources } from './resource';

beforeAll(() => {
    global.URL.createObjectURL = () => 'blob:mock';
    global.URL.revokeObjectURL = () => {};
    jest.useFakeTimers();
});
afterAll(() => {
    jest.useRealTimers();
});
beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
    jest.restoreAllMocks();
});

/** A player settlement with plenty of everything, and a toolmaker of size 2 */
function setUp() {
    const game = new Game({
        id: 'buildingUnitTest', startingPopulation: 20, startingTreasury: 100, skipTraitSelection: true,
        eventBanUntilDay: 1e9, startingBuildingSizes: { [Toolmaker.name]: 2 },
    });
    const settlement = game.settlements[0];
    const fillStorages = () => settlement.resourceStorages.filter(storage => storage.cumulates)
        .forEach(storage => storage.amount.setNewBaseValue(200, 'test'));
    fillStorages();
    const building = settlement.getBuildingByName(Toolmaker.name);
    const getAmount = resource => settlement.resourceStorages.find(storage => storage.resource === resource).amount.baseValue;
    const getState = () => ({
        displayName: building.displayName, output: building.outputResource.name, 
        buildCost: building.buildInputs.map(([resource, amount]) => [resource.name, amount]),
        inputs: building.inputResources.map(input => input.resource.name), upgradeIndex: building.currentUpgradeIndex,
    });
    return { game, settlement, building, getAmount, getState, fillStorages };
}

describe('upgrading a building', () => {
    test('its text names the building as the player sees it', () => {
        // Seen in a play test: "Mud Huts will now produce brick houses", for Wooden Huts
        const { settlement } = setUp();
        const housing = settlement.getBuildingByName(Housing.name);
        housing.upgrade(settlement.resourceStorages, true);
        expect(housing.getUpgradeText(settlement.resourceStorages)[0]).toBe('Wooden Huts will now produce brick houses instead of wooden huts');
    });

    test('says how much is missing without the noise of floating point numbers', () => {
        // Seen in a play test: "need 234.2660000000001 more"
        const { settlement, building } = setUp();
        const [resource, amount] = building.upgrades[0].newBuildCost[0];
        const stock = settlement.resourceStorages.find(storage => storage.resource === resource).amount;
        stock.setNewBaseValue(amount*building.size.currentValue - 34.266, 'test');
        expect(amount*building.size.currentValue - stock.baseValue).not.toBe(34.266); // The noise
        expect(building.getUpgradeText(settlement.resourceStorages).join('\n')).toMatch(/need 34.266 more$/m);
    });

    test('at size 0 it says that the upgrade is free, and what each size costs, instead of "Need 0"', () => {
        const { settlement, building } = setUp();
        building.forceNewSize(0);
        const perSize = building.upgrades[0].newBuildCost.map(([resource, amount]) => `${amount} ${resource.name}`).join(', ');
        const text = building.getUpgradeText(settlement.resourceStorages);
        expect(text).toContain(`Free at size 0 (each size costs ${perSize})`);
        expect(text.join('\n')).not.toMatch(/Need/);
    });

    test('a building with a maximum size says so before it is reached, and when it is', () => {
        const { settlement } = setUp();
        const cabin = settlement.getBuildingByName(HuntingCabin.name);
        const max = cabin.size.max.currentValue;
        cabin.forceNewSize(max - 1);
        expect(cabin.getBuildText(settlement.resourceStorages)).toContain(`\nIt can't get larger than size ${max}`);
        cabin.forceNewSize(max);
        expect(cabin.getBuildText(settlement.resourceStorages)).toEqual([`This building can't get any larger than size ${max}`]);
    });

    test('does nothing while the upgrade has not been researched', () => {
        const { settlement, building, getAmount, getState } = setUp();
        const before = [getState(), getAmount(Resources.stoneBricks)];
        settlement.upgradeBuilding(building, 1);
        expect([getState(), getAmount(Resources.stoneBricks)]).toEqual(before);
    });

    test('does nothing if a resource is missing', () => {
        const { settlement, building, getAmount, getState } = setUp();
        building.upgrades[0].unlocked = true;
        settlement.resourceStorages.find(storage => storage.resource === Resources.iron).amount.setNewBaseValue(49, 'test');
        const before = getState();
        settlement.upgradeBuilding(building, 1);
        expect(getState()).toEqual(before);
        expect(getAmount(Resources.stoneBricks)).toBe(200);
    });

    test('costs resources for each unit of size', () => {
        const { settlement, building, getAmount, getState } = setUp();
        building.upgrades[0].unlocked = true;
        settlement.upgradeBuilding(building, 1);
        expect(getState()).toMatchObject({ displayName: Toolmaker.ironBlacksmith, output: 'iron tools', upgradeIndex: 1 });
        expect(getAmount(Resources.stoneBricks)).toBe(150);
        expect(getAmount(Resources.iron)).toBe(150);
    });

    test('downgrading goes back one step at a time, and then stops', () => {
        const { settlement, building, getState, fillStorages } = setUp();
        building.upgrades.forEach(upgrade => { upgrade.unlocked = true; });
        const states = [getState()];
        settlement.upgradeBuilding(building, 1);
        states.push(getState());
        settlement.upgradeBuilding(building, 1);
        expect(getState().displayName).toBe(Toolmaker.steelBlacksmith);
        settlement.upgradeBuilding(building, -1);
        expect(getState()).toEqual(states[1]);
        settlement.upgradeBuilding(building, -1);
        expect(getState()).toEqual(states[0]);
        settlement.upgradeBuilding(building, -1);
        expect(getState()).toEqual(states[0]);
        // And it can be upgraded again
        fillStorages();
        settlement.upgradeBuilding(building, 1);
        expect(getState()).toEqual(states[1]);
    });

    test('upgrading the homes neither sends workers away nor disarms soldiers, though the homes are gone for a moment', () => {
        const { game, settlement } = setUp();
        for (let day = 0; day < 3; day++) game.gameClock.forceTick(); // The population can't change on day 1
        const housing = settlement.getBuildingByName(Housing.name);
        housing.upgrades[0].unlocked = true;
        settlement.army.getUnitStorages().forEach(({ amount }) => amount.setNewBaseValue(0, 'test')); // setUp() filled them
        settlement.armSoldiers(Resources.stoneSpears, settlement.populationSizeExternal.currentValue);
        const getWorkers = () => settlement.resourceBuildings.map(({ id, filledJobs }) => [id, filledJobs.currentValue]);
        const before = [getWorkers(), settlement.soldiers.currentValue, settlement.unemployed.currentValue];
        expect(settlement.autoManageUnemployed).toBe(false);
        settlement.upgradeBuilding(housing, 1);
        expect(housing.displayName).toBe(Housing.woodenHuts);
        expect([getWorkers(), settlement.soldiers.currentValue, settlement.unemployed.currentValue]).toEqual(before);
        settlement.upgradeBuilding(housing, -1);
        expect([getWorkers(), settlement.soldiers.currentValue, settlement.unemployed.currentValue]).toEqual(before);
    });

    test('upgrading past the last upgrade does nothing', () => {
        const { settlement } = setUp();
        const housing = settlement.getBuildingByName(Housing.name);
        housing.upgrades.forEach(() => housing.upgrade(settlement.resourceStorages, true));
        settlement.upgradeBuilding(housing, 1);
        expect(housing.displayName).toBe(Housing.brickHouses);
        expect(housing.currentUpgradeIndex).toBe(housing.upgrades.length);
    });
});

describe('goods that are destroyed are mentioned', () => {
    const findStorage = (settlement, resource) => settlement.resourceStorages.find(storage => storage.resource === resource);

    test('an upgrade says that it destroys the stock of the old goods, and the message log says how much', () => {
        const { game, settlement, building, getAmount } = setUp();
        building.upgrades[0].unlocked = true;
        expect(building.getUpgradeText(settlement.resourceStorages)).toContain('Destroys the stock of stone tools: 200, less what is used today');
        playerActions.upgrade.do(game, { settlement, building });
        expect(getAmount(Resources.stoneTools)).toBeLessThan(200);
        expect(game.messageLog.slice(-1)[0].text).toBe(`Upgrading the toolmaker of ${settlement.name} destroyed ${roundNumber(200 - getAmount(Resources.stoneTools), 1)} stone tools.`);
        expect(game.gameMessages).not.toContain(game.messageLog.slice(-1)[0].text); // No pop-up
    });

    test('the military blacksmith says that weapons are kept by arming citizens with them first (question 61)', () => {
        const { game, settlement } = setUp();
        const weaponMaker = settlement.getBuildingByName(WeaponMaker.name);
        weaponMaker.forceNewSize(1);
        weaponMaker.upgrade(settlement.resourceStorages, true); // Stone → iron weaponry
        settlement.resourceStorages.find(storage => storage.resource === Resources.ironWeaponry).amount.setNewBaseValue(40, 'test');
        const hint = 'To keep the iron weaponry, arm citizens with it first: soldiers keep their weapons';
        expect(weaponMaker.getDowngradeText(settlement.resourceStorages)).toEqual([
            `Undo ${WeaponMaker.ironBlacksmith}, which gives nothing back`, 'Destroys the stock of iron weaponry: 40, less what is used today', hint,
        ]);
        weaponMaker.upgrades[1].unlocked = true;
        expect(weaponMaker.getUpgradeText(settlement.resourceStorages).slice(-2)).toEqual(['Destroys the stock of iron weaponry: 40, less what is used today', hint]);
        // And it is true: what soldiers hold is not destroyed
        settlement.army.getUnitStorages().forEach(storage => storage.amount.setNewBaseValue(0, 'test')); // setUp() filled them
        expect(settlement.armSoldiers(Resources.ironSpears, 5)).toBe(true);
        settlement.upgradeBuilding(weaponMaker, -1);
        expect(weaponMaker.outputResource).toBe(Resources.stoneWeaponry);
        expect(settlement.resourceStorages.find(storage => storage.resource === Resources.ironSpears).amount.baseValue).toBe(5);
        // Tools are no weapons
        const { building } = setUp();
        building.upgrades[0].unlocked = true;
        expect(building.getUpgradeText(settlement.resourceStorages).join(' ')).not.toContain('arm citizens');
    });

    test('a downgrade says that it gives nothing back and destroys the new goods', () => {
        const { game, settlement, building, getAmount } = setUp();
        building.upgrade(settlement.resourceStorages, true);
        findStorage(settlement, Resources.ironTools).amount.setNewBaseValue(150, 'test');
        expect(building.getDowngradeText(settlement.resourceStorages)).toEqual([
            `Undo ${building.upgrades[0].name}, which gives nothing back`, 'Destroys the stock of iron tools: 150, less what is used today',
        ]);
        playerActions.downgrade.do(game, { settlement, building });
        expect(game.messageLog.slice(-1)[0].text).toMatch(/^Downgrading the Blacksmith \(Iron\) of .* destroyed [\d.]+ iron tools\.$/);
        expect(building.getDowngradeText(settlement.resourceStorages)).toEqual([]);
        expect(getAmount(Resources.ironTools)).toBeLessThan(150);
    });

    test('nothing is destroyed by an upgrade that keeps the goods, or when there are none', () => {
        const { settlement, building } = setUp();
        const housing = settlement.getBuildingByName(Housing.name);
        expect(housing.getStockDestroyed(settlement.resourceStorages, 1)).toBeNull(); // Homes aren't stored
        findStorage(settlement, Resources.stoneTools).amount.setNewBaseValue(0, 'test');
        expect(building.getStockDestroyed(settlement.resourceStorages, 1)).toBeNull();
    });

    test('demolishing a storage says which goods no longer fit', () => {
        const { settlement } = setUp();
        const storage = settlement.getBuildingByName(Storage.name);
        const wood = findStorage(settlement, Resources.wood);
        wood.amount.setNewBaseValue(wood.totalStorage.currentValue, 'test');
        const text = storage.getDemolishText(settlement.resourceStorages);
        expect(text[0]).toBe('Will reduce size by 1');
        const line = text.find(line => line.includes(' wood will no longer fit'));
        expect(line).toMatch(/^[\d.]+ wood will no longer fit: at the end of the day, it is sold as overflow up to the trade limit, and the rest is lost$/);
        expect(Number(line.split(' ')[0])).toBeCloseTo(wood.amount.currentValue - wood.totalStorage.currentValue + Resources.wood.storageMultiplier, 1);
    });
});

describe('BuildingComponent', () => {
    test.each([
        ['+', 'canAddWorkers', 'addWorkers'],
        ['-', 'canRemoveWorkers', 'addWorkers'],
        ['Build', 'canBuild', 'addToBuildingSize'],
        ['Demolish', 'canDemolish', 'addToBuildingSize'],
        ['Upgrade', 'canUpgrade', 'upgradeBuilding'],
        ['Downgrade', 'canDowngrade', 'upgradeBuilding'],
    ])('the %s button only takes clicks when it is allowed', (label, condition, callbackName) => {
        const { building } = setUp();
        const callback = jest.fn();
        const props = { building, buildText: [], upgradeText: [], isPlayerOwned: true, addWorkers: () => {}, [callbackName]: callback };
        const { rerender } = render(<BuildingComponent {...props} {...{ [condition]: false }} />);
        fireEvent.click(screen.getByText(label));
        expect(callback).not.toHaveBeenCalled();
        rerender(<BuildingComponent {...props} {...{ [condition]: true }} />);
        fireEvent.click(screen.getByText(label));
        expect(callback).toHaveBeenCalledTimes(1);
    });
});
