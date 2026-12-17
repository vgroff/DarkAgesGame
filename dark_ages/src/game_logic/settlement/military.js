/**
 * MilitaryUnits — static data class for all military unit definitions.
 *
 * Centralises attack values, weapon costs, and unit name lists so that
 * settlement.js, the events, and any future military code all share a single
 * source of truth. Keeping this in its own file avoids polluting resource.js
 * with military-specific data that has nothing to do with resource storage.
 *
 * Usage:
 *   import { MilitaryUnits } from './military';
 *   const atk = MilitaryUnits.attackValues['iron spears'];  // 1.2
 *   const cost = MilitaryUnits.weaponCosts['iron spears'];  // { resourceName: 'ironWeaponry', amount: 1 }
 *   MilitaryUnits.meleeUnitNames   // ['stone spears', ...]
 *   MilitaryUnits.bowUnitNames     // ['short bows', ...]
 *   MilitaryUnits.allUnitNames     // all melee + bow names
 */
export class MilitaryUnits {
    /**
     * Attack value per armed unit (used in army strength calculation).
     * Keyed by the unit resource's `.name` string.
     */
    static attackValues = {
        'stone spears':       0.6,
        'iron spears':        1.2,
        'iron swords':        1.8,
        'steel spears':       2.0,
        'steel short swords': 4.0,
        'steel long swords':  10.0,
        'short bows':         1.2,
        'war bows':           2.5,
        'long bows':          4.0,
    };

    /**
     * Weapon resource cost to arm one unit of each type.
     * `resourceName` is the key in the `Resources` object (camelCase).
     * `amount` is the number of weapons consumed per soldier.
     */
    static weaponCosts = {
        'stone spears':       { resourceName: 'stoneWeaponry', amount: 1 },
        'iron spears':        { resourceName: 'ironWeaponry',  amount: 1 },
        'iron swords':        { resourceName: 'ironWeaponry',  amount: 2 },
        'steel spears':       { resourceName: 'steelWeaponry', amount: 1 },
        'steel short swords': { resourceName: 'steelWeaponry', amount: 4 },
        'steel long swords':  { resourceName: 'steelWeaponry', amount: 10 },
        'short bows':         { resourceName: 'bows',          amount: 1 },
        'war bows':           { resourceName: 'bows',          amount: 3 },
        'long bows':          { resourceName: 'bows',          amount: 5 },
    };

    /** All melee unit resource `.name` strings, in ascending strength order. */
    static meleeUnitNames = [
        'stone spears',
        'iron spears',
        'iron swords',
        'steel spears',
        'steel short swords',
        'steel long swords',
    ];

    /** All bow unit resource `.name` strings, in ascending strength order. */
    static bowUnitNames = [
        'short bows',
        'war bows',
        'long bows',
    ];

    /** All unit resource `.name` strings (melee + bow). */
    static allUnitNames = [
        ...MilitaryUnits.meleeUnitNames,
        ...MilitaryUnits.bowUnitNames,
    ];
}
