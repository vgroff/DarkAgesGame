/** How sure and how bad: `error` should never happen, `warning` probably shouldn't, `text` is the game saying something untrue. */
export const SEVERITIES = ['error', 'warning', 'text'];

/**
 * Something that a check found.
 * @param {object} props
 * @param {string} props.check the name of the check
 * @param {string} props.severity one of SEVERITIES
 * @param {string} props.about the thing it is about, e.g. the path of a Variable
 * @param {*} props.actual
 * @param {*} props.expected
 * @param {string} [props.explanation] one sentence for the person who has to look into it
 * @param {number} props.day
 */
export function createProblem({ check, severity, about, actual, expected, explanation = '', day }) {
    if (!SEVERITIES.includes(severity)) throw Error(`unknown severity ${severity}`);
    return { check, severity, about, actual, expected, explanation, day };
}

const round = value => typeof value === 'number' ? String(Number(value.toFixed(4))) : String(value);

export function formatProblem({ check, severity, about, actual, expected, explanation, day, known }) {
    return `[${severity}] day ${day}, ${check}: ${about} is ${round(actual)}, expected ${round(expected)}.`
        + `${explanation ? ` ${explanation}` : ''}${known ? ` (known: ${known})` : ''}`;
}

/** Variables ignore changes smaller than 0.002%, and those add up over a chain of them. */
export function isClose(a, b, relative = 1e-3, absolute = 1e-3) {
    return Math.abs(a - b) <= Math.max(absolute, relative * Math.max(Math.abs(a), Math.abs(b)));
}
