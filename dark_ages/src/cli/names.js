/** Finding what the player meant by a name they typed, such as "lumberjack" for "lumberjack's hut". */
import { CliError } from './session';

export const simplify = text => String(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * @param {string} typed
 * @param {{ names: string[], value: * }[]} options the first name is the one that is shown
 * @param {string} what e.g. "building", for the error
 * @returns the value of the option. Capitals, spaces and punctuation don't matter, and the start of a name is enough
 * if it fits only one option.
 */
export function findOption(typed, options, what) {
    const text = simplify(typed);
    const allNames = options.map(({ names }) => names[0]).join(', ');
    if (!text) throw new CliError(`Which ${what}? Choose one of: ${allNames}`);
    const matching = test => options.filter(({ names }) => names.some(name => test(simplify(name))));
    for (const test of [name => name === text, name => name.startsWith(text), name => name.includes(text)]) {
        const found = matching(test);
        if (found.length === 1) return found[0].value;
        if (found.length > 1) {
            const exact = found.filter(({ names }) => simplify(names[0]) === text);
            if (exact.length === 1) return exact[0].value;
            throw new CliError(`"${typed}" could be: ${found.map(({ names }) => names[0]).join(', ')}`);
        }
    }
    throw new CliError(`There is no ${what} "${typed}". Choose one of: ${allNames}`);
}

/** Reads a number. A sign in front means a change, e.g. "+3" or "-0.1". */
export function readNumber(text, what) {
    if (text === undefined || text.trim() === '' || !Number.isFinite(Number(text))) throw new CliError(`${what} has to be a number, not "${text ?? ''}"`);
    return { value: Number(text), isChange: /^[+-]/.test(text.trim()) };
}

/** Reads the number of something in a list that is shown numbered from 1, e.g. a choice. Returns its index from 0. */
export function readListNumber(text, what, length) {
    const { value } = readNumber(text, what);
    if (!Number.isInteger(value) || value < 1 || value > length) throw new CliError(`${what} has to be a whole number from 1 to ${length}, not "${text}"`);
    return value - 1;
}

/**
 * Splits the words into a name and a number at the end, e.g. ["iron", "spears", "5"]. Without a default number the last
 * word is always the number, so that a mistake there is reported as such.
 */
export function splitNumber(words, defaultNumber) {
    const last = words[words.length - 1];
    const isNumber = last !== undefined && last.trim() !== '' && Number.isFinite(Number(last));
    if (isNumber || (defaultNumber === undefined && words.length > 1)) return { name: words.slice(0, -1).join(' '), number: last };
    return { name: words.join(' '), number: defaultNumber };
}
