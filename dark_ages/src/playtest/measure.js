/**
 * Measures the progress of games of the command line (GDP, army, research...) at the same days, to compare runs and
 * testers. See measureGame.js. In the folder dark_ages:
 *
 *   node src/playtest/measure.js <game.json> [more game files...] [--every 60] [--json]
 *
 * --every: the days between rows (default 60); the last row is always the end of the game.
 * --json: one object per game, with its rows (`checkpoints`), instead of the tables.
 */
'use strict';
const path = require('path');
const fs = require('fs');
require('../cli/node');

// The game writes a lot to the console
console.log = console.info = console.debug = () => {};
const { formatResults, measureGameFile } = require('./measureGame');

const args = process.argv.slice(2);
const files = [];
let every = 60;
let json = false;
for (let i = 0; i < args.length; i++) {
    if (args[i] === '--every') every = Number(args[++i]);
    else if (args[i] === '--json') json = true;
    else files.push(args[i]);
}
if (files.length === 0 || !(every > 0)) {
    process.stderr.write('Usage: node src/playtest/measure.js <game.json> [more game files...] [--every 60] [--json]\n');
    process.exit(1);
}

/** Short names that still tell the games apart: the end of the path, as far as needed */
function getNames(fileNames) {
    const parts = fileNames.map(fileName => path.resolve(fileName).split(path.sep));
    for (let length = 1; ; length++) {
        const names = parts.map(list => list.slice(-length).join('/'));
        if (new Set(names).size === names.length || length >= Math.max(...parts.map(list => list.length))) return names;
    }
}

const names = getNames(files);
const results = files.map((fileName, i) => measureGameFile(JSON.parse(fs.readFileSync(fileName, 'utf8')), { every, name: names[i] }));
process.stdout.on('error', error => { if (error.code !== 'EPIPE') throw error; });
process.stdout.write((json ? JSON.stringify(results, null, 2) : formatResults(results)) + '\n');
