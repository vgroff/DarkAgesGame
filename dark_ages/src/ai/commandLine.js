/** Shared by the scripts */

import { parseArgs } from 'util';

/**
 * Read options such as --generations 50 from the command line.
 *
 * @param {string} usage - shown for --help
 * @param {object} defaults - by option name. The type of the default (string, number or boolean) is the type of the option
 * @returns {object} the same keys, with the values from the command line where given
 */
export function readOptions(usage, defaults) {
    const { values } = parseArgs({
        options: {
            help: { type: 'boolean' },
            ...Object.fromEntries(Object.entries(defaults).map(([name, value]) =>
                [name, { type: typeof value === 'boolean' ? 'boolean' : 'string' }]
            )),
        },
    });
    if (values.help) {
        console.log(usage);
        process.exit();
    }
    return Object.fromEntries(Object.entries(defaults).map(([name, defaultValue]) => {
        const value = values[name];
        if (value === undefined) return [name, defaultValue];
        if (typeof defaultValue !== 'number') return [name, value];
        if (Number.isNaN(Number(value))) throw Error(`--${name} should be a number, not "${value}"`);
        return [name, Number(value)];
    }));
}

/** @param {Array<Array<string|number>>} rows - the first row is the header. Numbers get 3 decimals, unless whole */
export function formatTable(rows) {
    const cells = rows.map(row => row.map(cell =>
        typeof cell === 'number' && !Number.isInteger(cell) ? cell.toFixed(3) : String(cell)));
    const widths = cells[0].map((_, column) => Math.max(...cells.map(row => row[column].length)));
    return cells.map(row => row.map((cell, column) =>
        typeof rows.at(-1)[column] === 'number' ? cell.padStart(widths[column]) : cell.padEnd(widths[column])
    ).join('  ').trimEnd()).join('\n');
}
