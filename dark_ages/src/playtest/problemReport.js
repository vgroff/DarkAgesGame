/** Puts the problems of many games together: each kind once, with how often it happened and how to make it happen. */
import { formatProblem } from './problem';

/**
 * Problems are of the same kind if they are the same known problem, or have the same check and are about the same thing,
 * apart from the numbers in it and which building or resource it is.
 */
export function getKind({ check, about, known }) {
    const thing = about.replace(/\b(buildings|resources|market|rations)\/[^/]+\//, '$1/*/').replace(/-?\d+(\.\d+)?/g, '#');
    return known || `${check}: ${thing}`;
}

export const formatMove = ({ type, ...params }) => [type, ...Object.values(params)].join(' ');
export const formatSteps = steps => steps.map(({ day, move }) => `day ${day}: ${formatMove(move)}`).join('; ') || 'none';

/** What to remember of a game, as small as possible: the first problem of each kind, and how often it happened. */
export function summarizeGame(setup, { problems, steps, ...rest }) {
    const firsts = new Map();
    for (const problem of problems) {
        const kind = getKind(problem);
        if (!firsts.has(kind)) firsts.set(kind, { kind, count: 0, problem });
        firsts.get(kind).count += 1;
    }
    return { setup, steps, kinds: [...firsts.values()], ...rest };
}

export class ProblemReport {
    /** @param {object[]} games from summarizeGame() */
    constructor(games) {
        this.games = games;
        this.kinds = new Map(); // kind -> { kind, known, count, games, example: { problem, setup, steps } }
        for (const { setup, steps, kinds } of games) {
            for (const { kind, count, problem } of kinds) {
                const entry = this.kinds.get(kind) || { kind, known: problem.known, count: 0, games: 0, example: null };
                entry.count += count;
                entry.games += 1;
                // The one with the fewest moves is the easiest to look into
                if (!entry.example || problem.step < entry.example.problem.step) entry.example = { problem, setup, steps };
                this.kinds.set(kind, entry);
            }
        }
    }
    /** @returns {object[]} most common first */
    getEntries({ known }) {
        return [...this.kinds.values()].filter(entry => Boolean(entry.known) === known).sort((a, b) => b.games - a.games);
    }
    getSummary() {
        const total = getNumber => this.games.reduce((sum, game) => sum + getNumber(game), 0);
        const busiest = Math.max(...this.games.map(({ maxRecalculations }) => maxRecalculations));
        return `Played ${this.games.length} games, ${total(({ days }) => days)} days and ${total(({ steps }) => steps.length)} moves. `
            + `${total(({ isGameOver }) => Number(isGameOver))} games were lost. The busiest day or move took ${busiest} recalculations.`;
    }
    static formatEntry({ kind, known, count, games, example }) {
        return `${known ? `${kind}: ` : ''}${count}x in ${games} games, e.g. seed ${example.setup.gameSeed}: ${formatProblem(example.problem)}`;
    }
}
