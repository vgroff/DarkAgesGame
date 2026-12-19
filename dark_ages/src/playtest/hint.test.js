/** The hint script for play testers (hint.js): parsing, one hint at a time, topics, the log, and the real hints file. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parseHints, run } from './hint';

const SAMPLE = `# Title
## basics
- **B-one** [time] First
  and more.
- **B-two** [food] Second
## helpful
- **H-one** [food] Third
## notes
- **X-1** [food] Not a level
## advanced
- **A-one** [coal] Fourth
`;

let dir;
let file;
let log;
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hint-'));
    file = path.join(dir, 'learnings.md');
    log = path.join(dir, 'hints.log');
    fs.writeFileSync(file, SAMPLE);
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const hint = (...args) => run([...args, '--learnings', file, '--log', log], new Date('2026-12-19T10:00:00Z'));

test('parses levels, topics and text over several lines, and skips other headings', () => {
    expect(parseHints(SAMPLE).map(h => [h.id, h.level, h.topic])).toEqual([
        ['B-one', 'basics', 'time'], ['B-two', 'basics', 'food'], ['H-one', 'helpful', 'food'], ['A-one', 'advanced', 'coal'],
    ]);
    expect(parseHints(SAMPLE)[0].text).toBe('First and more.');
});

test('gives one hint at a time, in order, and logs time, level, topic and id', () => {
    expect(hint('basics').output).toBe('[basics hint, time] First and more.');
    expect(hint('basics').output).toBe('[basics hint, food] Second');
    expect(hint('basics').output).toBe('No more basics hints.');
    expect(fs.readFileSync(log, 'utf8')).toBe('2026-12-19T10:00:00.000Z\tbasics\ttime\tB-one\n2026-12-19T10:00:00.000Z\tbasics\tfood\tB-two\n');
});

test('a topic picks the next hint of that topic only, and a bad topic or level is refused', () => {
    expect(hint('basics', 'food').output).toBe('[basics hint, food] Second');
    expect(hint('basics', 'food').output).toBe('No more basics hints on food.');
    expect(hint('basics', 'nothing').code).toBe(1);
    expect(hint('expert').code).toBe(1);
});

test('lists topics and counts hints used per level', () => {
    expect(run(['--list-topics', '--learnings', file]).output).toContain('food (basics: 1, helpful: 1, advanced: 0)');
    hint('basics'); hint('advanced');
    expect(run(['--count', '--log', log, '--learnings', file]).output).toBe('Hints used: 2 (basics: 1, helpful: 0, advanced: 1)');
});

test('the real learnings file has unique ids, known levels and a topic for every hint', () => {
    const hints = parseHints(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'plans', 'playtesting', 'learnings.md'), 'utf8'));
    expect(new Set(hints.map(h => h.id)).size).toBe(hints.length);
    ['basics', 'helpful', 'advanced'].forEach(level => expect(hints.filter(h => h.level === level).length).toBeGreaterThan(5));
    hints.forEach(h => expect(h.id[0]).toBe(h.level[0].toUpperCase()));
});
