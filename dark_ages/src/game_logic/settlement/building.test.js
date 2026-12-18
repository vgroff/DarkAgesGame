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
        // What is missing is counted from the stock at the end of today, what the screen shows (open question 37)
        stock.setNewBaseValue(amount*building.size.currentValue - 34.266 - (stock.currentValue - stock.baseValue), 'test');
        expect(amount*building.size.currentValue - stock.currentValue).not.toBe(34.266); // The noise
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
        expect(weaponMaker.getUpgradeText(settlement.resourceStorages)).toEqual(expect.arrayContaining(['Destroys the stock of iron weaponry: 40, less what is used today', hint])); // The inputs per worker follow (question 44)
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

    const rowOf = (settlement, building) => {
        const outputStorage = settlement.resourceStorages.find(storage => storage.resource === building.outputResource);
        return render(<BuildingComponent building={building} outputStorage={outputStorage} isPlayerOwned={true} addWorkers={() => {}} buildText={[]} upgradeText={[]} />);
    };

    test('a row shows the building\'s own production and, apart from it, the daily change of the whole stock (open question 52)', () => {
        const { settlement } = setUp();
        const farm = settlement.getBuildingByName('farm');
        const cabin = settlement.getBuildingByName(HuntingCabin.name);
        cabin.forceNewSize(1);
        cabin.setNewFilledJobs(2);
        const texts = [farm, cabin].map(building => {
            const { container, unmount } = rowOf(settlement, building);
            const text = container.textContent;
            unmount();
            return text;
        });
        texts.forEach((text, i) => {
            const own = [farm, cabin][i].totalProduction.currentValue;
            expect(own).toBeGreaterThan(0);
            expect(text).toContain(`Production: ${roundNumber(own, 2)}`);
        });
        // The same stock for both
        const changes = texts.map(text => text.match(/food stock, daily change: ([+-]?[\d.]+)/)[1]);
        expect(changes[0]).toBe(changes[1]);
        expect(farm.totalProduction.currentValue).not.toBeCloseTo(cabin.totalProduction.currentValue);
    });

    test('its tooltip calls the production just "production", not "Wooden Huts\' Wooden Huts production" (open question 75)', async () => {
        const error = jest.spyOn(console, 'error').mockImplementation(() => {}); // MUI complains about tooltips in tests
        const { settlement } = setUp();
        const housing = settlement.getBuildingByName(Housing.name);
        housing.upgrade(settlement.resourceStorages, true);
        rowOf(settlement, housing);
        fireEvent.mouseOver(screen.getByText(/Wooden Huts/));
        const tooltip = await screen.findByRole('tooltip');
        expect(tooltip).toHaveTextContent(/Production: \d/);
        expect(tooltip).toHaveTextContent(/Wooden Huts' building size/); // The others keep their names
        expect(tooltip).not.toHaveTextContent(/Wooden Huts production/);
        // Where the building isn't said already, the full name stays
        expect(housing.totalProduction.name).toBe('Wooden Huts production');
        error.mockRestore();
    });
});

describe('building and upgrading may use the stock on the screen, the stock at the end of today (open question 37)', () => {
    const { makeWorkshop } = require('./resourceTestHelpers');
    const { CharcoalKiln, ConstructionSite, Farm, LumberjacksHut } = require('./building');
    const { wood, labourTime } = Resources;
    /** 2 wood and 10 labour time in stock; 5 lumberjacks make 5 wood a day, and each worker of the kiln uses 0.9 */
    const makeYard = (kilnWorkers = 0) => makeWorkshop({
        buildings: [[Farm, 0], [LumberjacksHut, 5], [CharcoalKiln, kilnWorkers], [ConstructionSite, 0]],
        stock: { wood: 2, labourTime: 10 },
    });

    test('what is made today can pay for it, down to exactly 0 at the end of the day, and the next day starts from there', () => {
        const { buildings: [farm, hut], storages, storage, stock, expected, clock } = makeYard();
        expect([stock(wood), expected(wood)]).toEqual([2, 7]); // 5 made today
        expect(farm.canBuild(storages)).toBe(true); // Costs 5 wood
        expect(farm.getBuildText(storages).join('')).toMatch(/Costs 5 wood \(3 of it from what is added today\)/);
        farm.build(storages);
        expect([stock(wood), storage(wood).owedToday.currentValue, expected(wood)]).toEqual([0, 3, 2]);
        expect(hut.totalProduction.currentValue).toBe(5); // Nothing changes for the lumberjacks
        expect(farm.canBuild(storages)).toBe(false); // 2 wood left, so not again
        expect(farm.getBuildText(storages).join('')).toMatch(/Costs 5 wood, need another 3/);
        clock.forceTick();
        expect([stock(wood), storage(wood).owedToday.currentValue, expected(wood)]).toEqual([2, 0, 7]);
    });

    test('what is owed and not paid today, because fewer workers make it, is paid the next day, first', () => {
        const { buildings: [farm, hut], storages, storage, stock, expected, clock } = makeYard();
        farm.build(storages); // 2 wood from the stock, 3 owed from the 5 that the lumberjacks make today
        hut.setNewFilledJobs(0); // Now nothing is made, and the 3 can't be paid today
        expect([stock(wood), storage(wood).owedToday.currentValue, expected(wood)]).toEqual([0, 3, 0]);
        clock.forceTick();
        expect([stock(wood), storage(wood).owedToday.currentValue, expected(wood)]).toEqual([0, 3, 0]); // Still owed
        expect(storage(wood).owedToday.explanations.map(({ text }) => text).join(' ')).toMatch(/not paid yesterday: 3/);
        expect(farm.canBuild(storages)).toBe(false);
        storage(wood).oneOffSupply(1, 'test'); // The stock pays first
        expect([stock(wood), expected(wood)]).toEqual([1, 0]);
        clock.forceTick();
        expect([stock(wood), storage(wood).owedToday.currentValue]).toEqual([0, 2]);
        hut.setNewFilledJobs(5); // And what is made
        expect(expected(wood)).toBe(3);
        clock.forceTick();
        expect([stock(wood), storage(wood).owedToday.currentValue, expected(wood)]).toEqual([3, 0, 8]); // Paid, so free again
    });

    test('what is used today counts too: enough at the start of the day is not enough, if the screen shows less', () => {
        const { buildings: [farm, , kiln], storages, stock, expected } = makeYard(2); // The kiln uses 1.8 of the wood
        expect(stock(wood)).toBe(2);
        expect(expected(wood)).toBeCloseTo(5.2);
        expect(farm.canBuild(storages)).toBe(true);
        kiln.setNewFilledJobs(3); // Uses 2.7 now
        expect(expected(wood)).toBeCloseTo(4.3);
        expect(farm.canBuild(storages)).toBe(false);
        expect(farm.getBuildText(storages).join('')).toMatch(/need another 0.7/);
    });

    test('what is owed for building goes before any other use, also if that comes later in the day', () => {
        const { buildings: [farm, , kiln], storages, expected } = makeYard(0);
        farm.build(storages); // 2 from the stock, 3 owed from the 5 that are made today
        kiln.setNewFilledJobs(5); // Wants 4.5 wood, but only 2 are left
        expect(kiln.minPropDemandSatisfied.currentValue).toBeCloseTo(2 / 4.5);
        expect(expected(wood)).toBeCloseTo(0);
    });

    test('a purchase or a delivery can pay for it too', () => {
        const { buildings: [farm, hut], storages, storage, stock, expected } = makeYard();
        hut.setNewFilledJobs(0);
        expect(farm.canBuild(storages)).toBe(false);
        storage(wood).deliver(1, 'test delivery');
        expect([stock(wood), expected(wood)]).toEqual([3, 3]); // A delivery that fits goes into the stock
        const bought = new (require('../UIUtils').Variable)({ name: 'bought', startingValue: 3 });
        storage(wood).addSupply(bought, true);
        expect(expected(wood)).toBe(6);
        farm.build(storages);
        expect([stock(wood), storage(wood).owedToday.currentValue, expected(wood)]).toEqual([0, 2, 1]);
    });

    test('an upgrade follows the same rule, and the action says what is missing', () => {
        const { game, settlement, building } = setUp();
        const [[resource, perSize]] = building.upgrades[0].newBuildCost;
        building.upgrades[0].unlocked = true;
        const needed = perSize * building.size.currentValue;
        const storage = settlement.resourceStorages.find(storage => storage.resource === resource);
        const setShown = shown => storage.amount.setNewBaseValue(storage.amount.baseValue + shown - storage.amount.currentValue, 'test');
        setShown(needed - 2);
        expect(storage.amount.currentValue).toBeCloseTo(needed - 2);
        expect(playerActions.upgrade.can(game, { settlement, building }).reason).toBe(`You need 2 more ${resource.name}`);
        setShown(needed);
        expect(playerActions.upgrade.can(game, { settlement, building }).allowed).toBe(true);
        playerActions.upgrade.do(game, { settlement, building });
        expect(building.currentUpgradeIndex).toBe(1);
        expect(storage.amount.currentValue).toBeCloseTo(0);
    });
});
