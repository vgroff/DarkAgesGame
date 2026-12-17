/**
 * nodeSetup.js
 *
 * Lets plain Node run the game code, without Jest or a browser. Load it before anything else:
 *   node -r ./src/ai/nodeSetup.js src/ai/train.js
 *
 * - Babel translates import/export and JSX when a file of ours is loaded
 * - jsdom stands in for the browser, which the game's UI libraries expect when they are imported
 */

'use strict';

const Module = require('module');
const path = require('path');

process.env.NODE_ENV = process.env.NODE_ENV || 'test'; // babel-preset-react-app needs one

const babel = require('@babel/core');
const { JSDOM } = require('jsdom');

const sourceFolder = path.resolve(__dirname, '..') + path.sep;
const loadPlainJs = Module._extensions['.js'];
Module._extensions['.js'] = (module, filename) => {
    if (!filename.startsWith(sourceFolder)) {
        loadPlainJs(module, filename);
        return;
    }
    const { code } = babel.transformFileSync(filename, {
        presets: [[require.resolve('babel-preset-react-app'), { runtime: 'automatic' }]],
        babelrc: false,
        configFile: false,
        retainLines: true, // So that the line numbers in errors are right
        compact: false,
    });
    module._compile(code, filename);
};

const { window } = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost' });

// jsdom doesn't have these, and variable.js uses them
window.URL.createObjectURL = () => 'blob:mock';
window.URL.revokeObjectURL = () => {};

const browserGlobals = {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    URL: window.URL,
};
for (const [name, value] of Object.entries(browserGlobals)) {
    Object.defineProperty(global, name, { value, writable: true, configurable: true }); // Some are read-only in Node
}
