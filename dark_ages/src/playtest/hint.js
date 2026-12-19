/**
 * Hints on request for play testers: a help menu that costs score. It gives ONE hint at a time, from
 * plans/playtesting/learnings.md, and logs it. In the folder dark_ages:
 *
 *   node src/playtest/hint.js <level> [topic] --log <file>   level: basics | helpful | advanced
 *   node src/playtest/hint.js --list-topics
 *   node src/playtest/hint.js --count --log <file>           hints used per level
 *
 * --learnings <file>: another hints file (default plans/playtesting/learnings.md).
 *
 * The hint is the next one of that level (and topic, if given) that is not in the log yet. The log is a text file
 * with one line per hint given: `<ISO time> TAB <level> TAB <topic> TAB <hint id>`.
 *
 * Format of the hints file (kept simple on purpose):
 *   - `## basics`, `## helpful` or `## advanced` starts a level; other headings and text are ignored.
 *   - A hint is a list item: `- **<id>** [<topic>] <text>`. Text that goes on over more lines is indented by two spaces.
 *   - Hints are given in the order of the file.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const LEVELS = ['basics', 'helpful', 'advanced'];
const DEFAULT_FILE = path.join(__dirname, '..', '..', '..', 'plans', 'playtesting', 'learnings.md');
const ITEM = /^- \*\*([A-Za-z0-9-]+)\*\* \[([A-Za-z0-9-]+)\] (.*)$/;

/** The hints of a file as [{ id, level, topic, text }], in the order of the file. */
function parseHints(markdown) {
    const hints = [];
    let level = null;
    let last = null;
    markdown.split(/\r?\n/).forEach(line => {
        const heading = /^## (\w+)\s*$/.exec(line);
        if (heading) {
            level = LEVELS.includes(heading[1].toLowerCase()) ? heading[1].toLowerCase() : null;
            last = null;
            return;
        }
        const item = level && ITEM.exec(line);
        if (item) {
            last = { id: item[1], level, topic: item[2].toLowerCase(), text: item[3].trim() };
            hints.push(last);
        } else if (last && /^ {2}\S/.test(line)) {
            last.text += ' ' + line.trim();
        } else if (!line.trim() || !/^\s/.test(line)) {
            last = null;
        }
    });
    return hints;
}

/** The log as [{ time, level, topic, id }]. A missing file is an empty log. */
function readLog(file) {
    if (!file || !fs.existsSync(file)) return [];
    return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(line => {
        const [time, level, topic, id] = line.split('\t');
        return { time, level, topic, id };
    });
}

/** The next hint of the level (and topic) that is not in the log, or undefined. */
function nextHint(hints, log, level, topic) {
    const given = new Set(log.map(entry => entry.id));
    return hints.find(hint => hint.level === level && (!topic || hint.topic === topic) && !given.has(hint.id));
}

function topicsOf(hints) {
    const topics = {};
    hints.forEach(hint => {
        topics[hint.topic] = topics[hint.topic] || { basics: 0, helpful: 0, advanced: 0 };
        topics[hint.topic][hint.level]++;
    });
    return topics;
}

/** Runs the command line; returns { output, code }, and appends to the log when it gives a hint. */
function run(args, now = new Date()) {
    let file = DEFAULT_FILE;
    let log = null;
    let count = false;
    let listTopics = false;
    const positional = [];
    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--log') log = args[++i];
        else if (args[i] === '--learnings') file = args[++i];
        else if (args[i] === '--count') count = true;
        else if (args[i] === '--list-topics') listTopics = true;
        else positional.push(args[i]);
    }
    const usage = 'Usage: node src/playtest/hint.js <basics|helpful|advanced> [topic] --log <file>\n'
        + '       node src/playtest/hint.js --list-topics\n       node src/playtest/hint.js --count --log <file>';
    if (!fs.existsSync(file)) return { output: `No hints file: ${file}`, code: 1 };
    const hints = parseHints(fs.readFileSync(file, 'utf8'));

    if (listTopics) {
        const lines = Object.entries(topicsOf(hints)).sort().map(([topic, n]) => `${topic} (${LEVELS.map(level => `${level}: ${n[level]}`).join(', ')})`);
        return { output: lines.join('\n'), code: 0 };
    }
    if (count) {
        if (!log) return { output: usage, code: 1 };
        const entries = readLog(log);
        const lines = LEVELS.map(level => `${level}: ${entries.filter(entry => entry.level === level).length}`);
        return { output: `Hints used: ${entries.length} (${lines.join(', ')})`, code: 0 };
    }
    const [level, topic] = positional;
    if (!LEVELS.includes(level) || positional.length > 2 || !log) return { output: usage, code: 1 };
    if (topic && !hints.some(hint => hint.topic === topic.toLowerCase())) {
        return { output: `No hints on "${topic}". Topics: ${Object.keys(topicsOf(hints)).sort().join(', ')}`, code: 1 };
    }
    const hint = nextHint(hints, readLog(log), level, topic && topic.toLowerCase());
    if (!hint) return { output: `No more ${level} hints${topic ? ` on ${topic}` : ''}.`, code: 0 };
    fs.appendFileSync(log, `${now.toISOString()}\t${hint.level}\t${hint.topic}\t${hint.id}\n`);
    return { output: `[${hint.level} hint, ${hint.topic}] ${hint.text}`, code: 0 };
}

if (require.main === module) {
    const { output, code } = run(process.argv.slice(2));
    (code ? process.stderr : process.stdout).write(output + '\n');
    process.exitCode = code;
}

module.exports = { parseHints, readLog, nextHint, run, LEVELS };
