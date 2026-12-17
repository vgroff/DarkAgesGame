/** Puts the problems of many games together: each kind once, with how often it happened and how to make it happen. */
import { formatProblem } from './problem';

/** Problems are of the same kind if they are the same known problem, or have the same check and differ only in numbers. */
export function getKind({ check, about, known }) {
    return known || `${check}: ${about.replace(/-?\d+(\.\d+)?/g, '#')}`;
}

export const formatMove = ({ type, ...params }) => [type, ...Object.values(params)].join(' ');

export class ProblemReport {
    constructor() {
        this.kinds = new Map(); // kind -> { kind, known, count, seeds: Set, example: { problem, setup, steps } }
        this.games = 0;
        this.days = 0;
        this.moves = 0;
    }
    add(setup, { problems, steps, days }) {
        this.games += 1;
        this.days += days;
        this.moves += steps.length;
        for (const problem of problems) {
            const kind = getKind(problem);
            const entry = this.kinds.get(kind) || { kind, known: problem.known, count: 0, seeds: new Set(), example: null };
            entry.count += 1;
            entry.seeds.add(setup.gameSeed);
            // The earliest one is the easiest to look into
            if (!entry.example || problem.step < entry.example.problem.step) entry.example = { problem, setup, steps };
            this.kinds.set(kind, entry);
        }
    }
    /** @returns {object[]} most common first */
    getEntries({ known }) {
        return [...this.kinds.values()].filter(entry => Boolean(entry.known) === known).sort((a, b) => b.seeds.size - a.seeds.size);
    }
    /** @param {function} [shorten] ({ setup, steps, problem }) => shortenSteps(...), for the new problems */
    toText(shorten = null) {
        const formatEntry = ({ count, seeds, example }) => `${count}x in ${seeds.size} games, e.g. seed ${example.setup.gameSeed}: ${formatProblem(example.problem)}`;
        const lines = [`Played ${this.games} games, ${this.days} days and ${this.moves} moves.`, '', 'NEW PROBLEMS', ''];
        for (const entry of this.getEntries({ known: false })) {
            lines.push(formatEntry(entry));
            if (!shorten) continue;
            const { steps, problem, isConfirmed } = shorten(entry.example);
            lines.push(`    Setup: ${JSON.stringify(entry.example.setup)}`);
            lines.push(`    ${isConfirmed ? 'Moves' : 'Could not repeat it. All moves'}: ${steps.map(({ day, move }) => `day ${day}: ${formatMove(move)}`).join('; ') || 'none'}`);
            lines.push(`    Then: ${formatProblem(problem)}`);
        }
        lines.push('', 'KNOWN PROBLEMS', '', ...this.getEntries({ known: true }).map(entry => `${entry.kind}: ${formatEntry(entry)}`));
        return lines.join('\n');
    }
}
