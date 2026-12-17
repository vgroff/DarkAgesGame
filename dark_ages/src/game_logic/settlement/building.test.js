/**
 * building.test.js
 *
 * Upgrading and downgrading buildings, and the buttons that do it.
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Game from '../game';
import { Housing, Toolmaker, BuildingComponent } from './building';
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
    return { settlement, building, getAmount, getState, fillStorages };
}

describe('upgrading a building', () => {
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

    test('upgrading past the last upgrade does nothing', () => {
        const { settlement } = setUp();
        const housing = settlement.getBuildingByName(Housing.name);
        housing.upgrades.forEach(() => housing.upgrade(settlement.resourceStorages, true));
        settlement.upgradeBuilding(housing, 1);
        expect(housing.displayName).toBe(Housing.brickHouses);
        expect(housing.currentUpgradeIndex).toBe(housing.upgrades.length);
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
