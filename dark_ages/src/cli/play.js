/**
 * The command line of the game, for people and LLMs who play it as testers. See README.md.
 *
 *   node src/cli/play.js <command> [words] [--game <file>]
 */
'use strict';
require('./node');

// The game writes a lot to the console. The checks still see warnings and errors, see playtest/gameChecker.js.
console.log = console.info = console.debug = () => {};
const { main } = require('./main');

const { output, exitCode, timing } = main(process.argv.slice(2));
// "play.js ... | head" closes the pipe early. The game file is saved already, so that is fine.
process.stdout.on('error', error => { if (error.code !== 'EPIPE') throw error; });
process.stdout.write(output + '\n');
if (process.argv.includes('--timing')) {
    process.stderr.write(`Played ${timing.moves} moves and ${timing.days} days again in ${Math.round(timing.replay)} ms; `
        + `the command took ${Math.round(timing.total)} ms in all. Memory: ${Math.round(process.memoryUsage().rss / 1e6)} MB.\n`);
}
process.exitCode = exitCode;
