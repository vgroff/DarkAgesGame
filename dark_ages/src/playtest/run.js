/**
 * Plays many random games with all checks. In the folder dark_ages:
 *
 *   node src/playtest/run.js [--seeds 40] [--first 1] [--days 60] [--batch 10] [--keep]
 *
 * 12 days are a year. The results are in src/playtest/tmp/: games.jsonl has a line per game, and report.txt has each
 * problem once, with the shortest list of moves that leads to it. --keep adds to the games of an earlier run.
 *
 * Runs one process at a time. Each batch gets a new one, so that memory can't build up and a crash costs little.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const folder = path.join(__dirname, 'tmp');
const resultsFile = path.join(folder, 'games.jsonl');
const MAX_MINUTES = 30; // Per process

function readNumber(name, defaultValue) {
    const i = process.argv.indexOf(`--${name}`);
    return i < 0 ? defaultValue : Number(process.argv[i + 1]);
}

/** Directly starts the process that does the work, as stopping a parent would leave its children running on Windows. */
function runJest(settings) {
    return new Promise(resolve => {
        const child = spawn(process.execPath, [
            '--max-old-space-size=1536', path.join(root, 'node_modules/react-scripts/scripts/test.js'), '--watchAll=false', '--runInBand',
            '--testMatch', '**/src/playtest/randomPlay.test.js', // The default doesn't work in a folder below .claude
        ], { cwd: root, env: { ...process.env, CI: 'true', PLAYTEST: JSON.stringify({ folder, ...settings }) } });
        let output = '';
        child.stdout.on('data', data => { output += data; });
        child.stderr.on('data', data => { output += data; });
        const timer = setTimeout(() => child.kill(), MAX_MINUTES * 60 * 1000);
        const stop = () => { child.kill(); process.exit(1); };
        process.on('SIGINT', stop);
        process.on('SIGTERM', stop);
        child.on('exit', code => {
            clearTimeout(timer);
            process.off('SIGINT', stop);
            process.off('SIGTERM', stop);
            if (code !== 0) console.log(output.slice(-3000));
            resolve(code);
        });
    });
}

async function main() {
    const [first, count, days, batch] = [readNumber('first', 1), readNumber('seeds', 40), readNumber('days', 60), readNumber('batch', 10)];
    fs.mkdirSync(folder, { recursive: true });
    if (!process.argv.includes('--keep')) fs.writeFileSync(resultsFile, '');
    const allSeeds = Array.from({ length: count }, (_, i) => first + i);
    for (let i = 0; i < allSeeds.length; i += batch) {
        const seeds = allSeeds.slice(i, i + batch);
        await runJest({ seeds, days });
        const games = fs.readFileSync(resultsFile, 'utf8').trim().split('\n').filter(line => line).map(line => JSON.parse(line));
        const { time, memory } = games[games.length - 1] || {};
        console.log(`Seeds ${seeds[0]}-${seeds[seeds.length - 1]} done, ${games.length} games so far. The last one took ${Math.round(time / 1000)} s, with ${Math.round(memory / 1e6)} MB in use.`);
    }
    console.log('Making the report...');
    await runJest({ report: true });
    console.log(`Saved in ${path.join(folder, 'report.txt')}`);
}
main();
