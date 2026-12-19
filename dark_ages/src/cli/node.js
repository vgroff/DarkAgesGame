/**
 * Lets plain node run the game code, which is written for the browser. Babel translates the code as it is loaded, and
 * keeps the translations in src/cli/tmp so that the next time is faster. Like src/ai/gaWorker.js, but without jsdom,
 * which takes a second to load: the game only needs window.URL for its calculation logs, and nothing here is drawn.
 *
 * Not @babel/register: version 8 asks its worker thread about every file that is loaded, also the 800 files of
 * node_modules (MUI), and waits for the answer each time. That took 2 of the 5 seconds of a command (play test round 4).
 * Here only our own files are translated, in this thread, and Babel itself is only loaded when a file has changed.
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { addHook } = require('pirates');

process.env.NODE_ENV = process.env.NODE_ENV || 'test'; // Babel's preset for React needs it
const CACHE_DIR = path.join(__dirname, 'tmp', 'compiled');
const PRESET = require.resolve('babel-preset-react-app');
const BABEL_OPTIONS = {
    presets: [[PRESET, { runtime: 'automatic' }]],
    babelrc: false,
    configFile: false,
    sourceMaps: 'inline', // So that the stack of an error names the lines of the source
};
// A translation is kept for the file's name and contents, and the versions of Babel and the preset
const VERSIONS = ['@babel/core/package.json', 'babel-preset-react-app/package.json']
    .map(name => require(name).version).join(' ') + JSON.stringify(BABEL_OPTIONS) + process.env.NODE_ENV;

let babel = null;
function translate(code, filename) {
    const key = crypto.createHash('sha1').update(VERSIONS).update(filename).update(code).digest('hex');
    const cached = path.join(CACHE_DIR, `${key}.js`);
    try {
        return fs.readFileSync(cached, 'utf8');
    } catch (error) {
        // Not translated yet
    }
    babel = babel || require('@babel/core');
    const { code: translated } = babel.transformSync(code, { ...BABEL_OPTIONS, filename });
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    // Written under another name first, so that a command that runs at the same time never reads half a file
    const temporary = `${cached}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, translated);
    try {
        fs.renameSync(temporary, cached);
    } catch (error) {
        fs.rmSync(temporary, { force: true }); // Another command wrote it at the same time (Windows refuses to replace a file that is open)
    }
    return translated;
}

addHook(translate, { exts: ['.js', '.jsx'], ignoreNodeModules: true });
process.setSourceMapsEnabled(true);

global.window = { URL: { createObjectURL: () => 'blob:none', revokeObjectURL: () => {} } };
