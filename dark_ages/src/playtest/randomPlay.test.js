/**
 * Random games with all checks. The normal tests only play a few short ones. To play many, in Git Bash:
 *
 *   PLAYTEST_SEEDS=100 npx react-scripts test --watchAll=false --maxWorkers=2 --testPathPattern playtest/randomPlay
 *
 * Other settings: PLAYTEST_FIRST_SEED (default 1), PLAYTEST_DAYS (default 60, 12 days are a year) and PLAYTEST_SHORTEN=0
 * to not look for the shortest list of moves. The report is printed and saved in src/playtest/tmp/report.txt.
 */
import fs from 'fs';
import path from 'path';
import { createSetup, playGame, RandomPlayer, shortenSteps } from './randomPlayer';
import { ProblemReport } from './problemReport';

global.URL.createObjectURL = () => 'blob:mock';
global.URL.revokeObjectURL = () => {};

const readSetting = (name, defaultValue) => Number(process.env[name] || defaultValue);
const seeds = readSetting('PLAYTEST_SEEDS', 0);

function playRandomGames(firstSeed, count, days) {
    const report = new ProblemReport();
    for (let seed = firstSeed; seed < firstSeed + count; seed++) {
        const setup = createSetup(seed);
        report.add(setup, playGame({ setup, player: new RandomPlayer(setup), days }));
    }
    return report;
}

if (seeds > 0) {
    test('play many random games', () => {
        const start = Date.now();
        const report = playRandomGames(readSetting('PLAYTEST_FIRST_SEED', 1), seeds, readSetting('PLAYTEST_DAYS', 60));
        const playTime = Date.now() - start;
        const text = report.toText(process.env.PLAYTEST_SHORTEN === '0' ? null : shortenSteps)
            + `\n\nPlaying took ${Math.round(playTime / 1000)} s, all together ${Math.round((Date.now() - start) / 1000)} s.`;
        const file = path.join(__dirname, 'tmp', 'report.txt');
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
        process.stdout.write(`${text}\n\nSaved in ${file}\n`);
    }, 24 * 60 * 60 * 1000);
} else {
    test('a few short random games have no new problems', () => {
        const report = playRandomGames(1, 4, 15);
        expect(report.days).toBeGreaterThan(30);
        expect(report.getEntries({ known: false }).map(({ example }) => example.problem)).toEqual([]);
    }, 60000);
}
