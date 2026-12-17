/**
 * Lets plain node run the game code, which is written for the browser. Babel translates the code as it is loaded, and
 * keeps the translations in src/cli/tmp so that the next time is faster. Like src/ai/gaWorker.js, but without jsdom,
 * which takes a second to load: the game only needs window.URL for its calculation logs, and nothing here is drawn.
 */
'use strict';
const path = require('path');

process.env.NODE_ENV = process.env.NODE_ENV || 'test'; // Babel's preset for React needs it
process.env.BABEL_CACHE_PATH = process.env.BABEL_CACHE_PATH || path.join(__dirname, 'tmp', 'babel-cache');
const babelRegister = require('@babel/register');
(babelRegister.default || babelRegister)({
    presets: [[require.resolve('babel-preset-react-app'), { runtime: 'automatic' }]],
    babelrc: false,
    configFile: false,
    ignore: [/node_modules/],
    cache: true,
});

global.window = { URL: { createObjectURL: () => 'blob:none', revokeObjectURL: () => {} } };
