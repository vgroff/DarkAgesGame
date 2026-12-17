/**
 * Random games with all checks. The normal tests only play a few short ones. To play many, use run.js, which starts this
 * test in small batches with the environment variable PLAYTEST, a JSON object with:
 * - folder: where to put the results
 * - seeds, days: the games to play. Adds a line to games.jsonl after each.
 * - report: true to make report.txt of games.jsonl instead, and look for the shortest moves that lead to each new problem
 */
import fs from 'fs';
import path from 'path';
import { createSetup, playGame, RandomPlayer, shortenSteps } from './randomPlayer';
import { formatProblem } from './problem';
import { formatSteps, ProblemReport, summarizeGame } from './problemReport';

global.URL.createObjectURL = () => 'blob:mock';
global.URL.revokeObjectURL = () => {};

const settings = process.env.PLAYTEST ? JSON.parse(process.env.PLAYTEST) : null;
const MAX_TIME = 24 * 60 * 60 * 1000; // run.js stops it earlier
const MAX_MEMORY = 2e9;
const isOutOfMemory = () => process.memoryUsage().rss > MAX_MEMORY;

function playRandomGame(seed, days) {
    const setup = createSetup(seed);
    return summarizeGame(setup, playGame({ setup, player: new RandomPlayer(setup), days }));
}

function writeReport(folder) {
    const games = fs.readFileSync(path.join(folder, 'games.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
    const report = new ProblemReport(games);
    const file = path.join(folder, 'report.txt');
    const write = text => fs.appendFileSync(file, `${text}\n`);
    fs.writeFileSync(file, '');
    write(`${report.getSummary()}\n\nKNOWN PROBLEMS`);
    report.getEntries({ known: true }).forEach(entry => write(ProblemReport.formatEntry(entry)));
    const newProblems = report.getEntries({ known: false });
    write('\nNEW PROBLEMS');
    newProblems.forEach(entry => write(ProblemReport.formatEntry(entry)));
    write('\nHOW TO MAKE THE NEW PROBLEMS HAPPEN');
    for (const entry of newProblems) {
        if (isOutOfMemory()) break;
        write(`\n${entry.kind}`);
        const { steps, problem, isConfirmed } = shortenSteps(entry.example);
        write(`    Setup: ${JSON.stringify(entry.example.setup)}`);
        write(`    ${isConfirmed ? 'Moves' : 'Could not repeat it. All moves'}: ${formatSteps(steps)}`);
        write(`    Then: ${formatProblem(problem)}`);
    }
}

if (!settings) {
    test('a few short random games have no new problems', () => {
        const report = new ProblemReport([1, 2, 3, 4].map(seed => playRandomGame(seed, 13)));
        expect(report.getEntries({ known: false }).map(ProblemReport.formatEntry)).toEqual([]);
        expect(report.games.every(({ days }) => days >= 10)).toBe(true);
    }, 60000);
} else if (settings.report) {
    test('make the report', () => writeReport(settings.folder), MAX_TIME);
} else {
    test.each(settings.seeds)('play a random game with seed %i', seed => {
        if (isOutOfMemory()) throw Error('used too much memory, so did not play this game');
        const start = Date.now();
        const game = { ...playRandomGame(seed, settings.days), time: Date.now() - start, memory: process.memoryUsage().rss };
        fs.appendFileSync(path.join(settings.folder, 'games.jsonl'), `${JSON.stringify(game)}\n`);
    }, MAX_TIME);
}
