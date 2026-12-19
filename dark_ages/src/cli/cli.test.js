/** Plays short games through the command line, and checks that playing them again gives exactly the same game. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { listVariables } from '../playtest/variablePaths';
import { main } from './main';
import { findOption } from './names';
import { CliError, Session } from './session';

// jsdom doesn't have these, and variable.js uses them
global.URL.createObjectURL = () => 'blob:mock';
global.URL.revokeObjectURL = () => {};

let folder;
beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'dark-ages-cli-'));
});
afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(folder, { recursive: true, force: true });
});

const play = command => main(command.split(' '), { cwd: folder });
const readFile = () => JSON.parse(fs.readFileSync(path.join(folder, 'game.json'), 'utf8'));
/** Every Variable of the game, the messages and the events, as text */
const describe = game => [
    ...listVariables(game).map(({ path, variable }) => `${path} = ${variable.baseValue} ${variable.currentValue}`),
    ...game.messageLog.map(({ text, day }) => `${day}: ${text}`),
    ...game.settlements[0].settlementEvents.map(event => `${event.name}: ${event.read} ${event.lastTriggered} ${event.appliedChoice?.name}`),
].join('\n');

function expectOk(command, pattern = /./) {
    const { output, exitCode } = play(command);
    if (exitCode !== 0) throw Error(output);
    expect(output).toMatch(pattern);
    return output;
}

test('a short game, played again to exactly the same state', () => {
    expectOk('new --seed 5 --terrain Farmlands', /The clock is stopped: Player must choose all character traits/);
    expect(play('advance').output).toMatch(/Can't advance: There are unread messages/);
    expectOk('read', /Done/);
    expectOk('preset chieftain', /Done/);
    expectOk('ration food 0.6', /Done/);
    expectOk('ration coal -0.1', /Done/);
    expectOk('build farm', /Done/);
    expectOk('assign farm +2', /Done|Not allowed/);
    expectOk('upgrade farm', /Not allowed: There is no further upgrade/);
    expectOk('advance 3', /days? passed/);
    for (let i = 0; i < 40 && readFile().day < 13; i++) {
        // Messages and events stop the clock until they are read or answered
        const status = play('status').output;
        if (/Choose with: choose/.test(status)) expectOk('choose 1');
        else if (/unread message|\(new\)/.test(status)) expectOk('read');
        else expectOk('advance --until-event');
    }
    // As typed: `choose` counts from 1, and "sell X 0" is not the "buy" move that it stands for
    expect(play('history').output).toMatch(/: preset chieftain\r?\n/);

    const file = readFile();
    expect(file.steps.length).toBeGreaterThan(5);
    expect(file.steps.some(step => step.refused)).toBe(true);
    expect(file.day).toBeGreaterThan(10);

    // The same moves, live with all checks, and played again without them
    const live = new Session({ ...file, steps: [], day: 0, problems: [] });
    file.steps.forEach(({ day, move, command, continues }) => {
        while (live.game.gameClock.currentValue < day) live.nextDay('advance');
        live.act(move, 'test', command, continues);
    });
    while (live.game.gameClock.currentValue < file.day) live.nextDay('advance');
    const again = new Session({ ...file, checks: false });
    expect(describe(again.game)).toBe(describe(live.game));
    expect(live.file.steps).toEqual(file.steps);
    live.close();
    again.close();
}, 120000);

test('mistakes get an explanation, and change nothing', () => {
    expect(play('status')).toMatchObject({ exitCode: 1, output: expect.stringMatching(/There is no game/) });
    expectOk('new --seed 1');
    const before = fs.readFileSync(path.join(folder, 'game.json'), 'utf8');
    expect(play('new --seed 2')).toMatchObject({ exitCode: 1, output: expect.stringMatching(/--replace/) });
    expect(play('dance')).toMatchObject({ exitCode: 1, output: expect.stringMatching(/no command "dance"/) });
    expect(play('build castle')).toMatchObject({ exitCode: 1, output: expect.stringMatching(/no building "castle". Choose one of: .*Farm/) });
    expect(play('ration food lots')).toMatchObject({ exitCode: 1, output: expect.stringMatching(/has to be a number/) });
    expect(fs.readFileSync(path.join(folder, 'game.json'), 'utf8')).toBe(before);
}, 60000);

test('screens and help show what the player would see', () => {
    expectOk('new --seed 3 --scenario test');
    expectOk('status', /Popular support: .* \| Happiness: .* \| Health: /);
    expectOk('buildings', /Build: Will increase size by 1/);
    expectOk('market', /Food market sell price/);
    expectOk('army', /Army strength/);
    expectOk('character', /Personal traits/);
    expectOk('research', /Pooled research/);
    expectOk('neighbours', /They make/);
    expectOk('options', /You can:\n.*\n[\s\S]*You can't:/);
    expectOk('inspect happiness --depth 2', /^happiness\nHappiness: [\s\S]*\n {8}\S/);
    expectOk('inspect farm productivity', /^buildings\/farm\/productivity/);
    expectOk('inspect food ration', /^rations\/food\/demanded\nFood ration \(% of ideal\)/); // As the screen calls it
    expectOk('inspect food stock, daily change', /^resources\/food\/amount\nFood amount: /); // The label on the card of a building
    expectOk('inspect happiness from food', /^happiness\/Happiness from food\nHappiness from food: /); // In a tooltip, without a path of its own
    expectOk('inspect health from coal', /Health from coal: /); // There can be two: what it adds to health, and what it multiplies it by
    expectOk('inspect food market sell price/market sell price factor', /^market\/food\/market sell price\/market sell price factor\nMarket sell price factor: /); // A name on screen, then into its tooltip
    expect(play('inspect food market sell price/bogus').output).toMatch(/"bogus" is not in its tooltips. Its tooltip has: market sell price factor/);
    expect(play('options apothecary').output).not.toMatch(/advance/);
    expectOk('help', /advance/);
    expectOk('help assign', /assign <building>/);
    expectOk('tutorial', /How to Play[\s\S]*Struggling on the intended start/);
}, 60000);

test('actions say what really happened, and the market can be stopped', () => {
    expectOk('new --seed 3 --scenario test');
    expectOk('status', /Farm \d+\/\d+ · Production: [\d.]+ · 🌾 food stock, daily change: \S+ · Building size: \d+/);
    expect(play('buildings').output).not.toMatch(/\(Mud Huts\)/);
    // Nobody is unemployed, so only the one who leaves the hunting cabin can go to the farm
    expectOk('assign hunting -1', /^Done\. Hunting cabin has 2\/3 workers now\./);
    expectOk('assign farm +3', /^Only 1 of the 3 people could be put to work, as nobody else was unemployed\. Farm has \d+\/\d+ workers now\./);
    expect(play('buy coal 0').output).toBe("You aren't buying coal");
    expect(play('sell coal -0.1').output).toMatch(/To stop selling, type: sell coal 0/);
    expectOk('buy coal 0.05', /^Now buying 0\.05 coal per inhabitant per day \(was neither buying nor selling it\)\./);
    const coalLine = () => play('market').output.split('\n').find(line => line.startsWith('Coal:'));
    expect(coalLine()).toMatch(/coal[^:]*: 0\.05\/0\.62 · /); // What you buy, of at most 0.62
    // buy and sell add to what is chosen, and say what it comes to (question 82), also when they cross over
    expectOk('buy coal 0.02', /^Now buying 0\.07 coal per inhabitant per day \(was 0\.05\)\./);
    expectOk('sell coal 0.1', /^Now selling 0\.03 coal per inhabitant per day \(was buying 0\.07\)\./);
    expectOk('buy coal 0.08', /^Now buying 0\.05 coal per inhabitant per day \(was selling 0\.03\)\./);
    expectOk('buy coal 0', /^Now neither buying nor selling coal \(was buying 0\.05\)\./);
    expect(coalLine()).not.toMatch(/0\.05\//);
    expect(play('history').output).toMatch(/: buy coal 0.05\r?\n.*: buy coal 0.02\r?\n.*: sell coal 0.1\r?\n.*: buy coal 0.08\r?\n.*: buy coal 0\r?\n/);
    // Older game files have only the moves: buildings by the name the player sees
    const file = readFile();
    file.steps.forEach(step => delete step.command);
    fs.writeFileSync(path.join(folder, 'game.json'), JSON.stringify(file));
    expect(play('history').output).toMatch(/: removeWorkers hunting cabin 1\r?\n/);
    expect(play('cancel-trade 1').output).toBe('You have no trade agreements');
}, 60000);

test('history has one line per command: choose reads the event first, which is not another line', () => {
    expectOk('new --seed 7 --scenario bandits');
    expectOk('read');
    expectOk('advance', /Choose with: choose <1-3>/);
    expectOk('choose 3');
    const file = readFile();
    expect(file.steps.slice(-2).map(({ move: { type } }) => type)).toEqual(['readEvent', 'chooseForEvent']);
    const countChoose = () => play('history').output.split('\n').filter(line => line.endsWith(': choose 3')).length;
    expect(countChoose()).toBe(1);
    // Older files don't mark the moves that continue a command
    file.steps.forEach(step => delete step.continues);
    fs.writeFileSync(path.join(folder, 'game.json'), JSON.stringify(file));
    expect(countChoose()).toBe(1);
}, 60000);

test('a name means a building on screen first: the coal mine of the Mountains, not the locked plain one', () => {
    expectOk('new --seed 1 --terrain Mountains');
    expectOk('assign farm -1');
    expectOk('assign coal mine +1', /^Done\. Mountain coal mine has 1\/\d+ workers now\./);
}, 60000);

test('advance stops at a new season, and the top bar says when it comes (open question 38)', () => {
    expect(expectOk('new --seed 5 --terrain Farmlands')).toMatch(/Day 1, Spring, Year 1 · .* · Summer in 3 days \(coal ×0\.5\)/);
    expectOk('read');
    expectOk('preset chieftain');
    expect(expectOk('advance 10')).toMatch(/^3 days passed\. Stopped: summer began \(coal ×0\.5\)\.\n.*Autumn in 3 days \(coal ×1\)/);
    expect(expectOk('advance 2')).toMatch(/^2 days passed\.\n.*Autumn tomorrow/);
    // On the last day asked for, it is said, but advance didn't stop early
    expect(expectOk('advance')).toMatch(/^1 day passed\. Autumn began \(coal ×1\)\.\n/);
}, 60000);

test('a battle is shown as text, without the frame of its pop-up', () => {
    expectOk('new --seed 7 --scenario bandits');
    expectOk('read');
    expect(expectOk('advance', /Choose with: choose <1-3>/)).toMatch(/Stopped: the event "bandit raid" came up./);
    for (const wrong of ['0', '1.5', '4']) {
        expect(play(`choose ${wrong}`).output).toBe(`The number of the choice has to be a whole number from 1 to 3, not "${wrong}"`);
    }
    const battle = expectOk('choose 2', /⚔ Battle: bandit raid\nPhase: skirmish Round: 1 Ground advantage:\s0\n/); // \s: the UI has a non-breaking space there
    expect(play('history').output).toMatch(/: choose 2\r?\nNow/);
    expect(battle).toMatch(/🏹 Bow [\d.]+ \(\d+ archers\)/);
    expect(battle).toMatch(/battle skirmish, battle move in, battle flee/);
    const options = play('options battle').output;
    expect(options).toMatch(/You can't:\n  battle clash  \(Hold the line: Both sides fight in place\. Archers fire at 40% effectiveness into the melee\.[^)]*\): Only in the clash phase/);
    // What each move does, and its chances, as the tooltips of the buttons say (question 86)
    expect(options).toMatch(/  battle skirmish  \(Continue skirmishing: Both sides' archers exchange fire\. .* Your chance of success: [\d.]+ The enemy's chance of success: [\d.]+\)\n/);
    expect(options).toMatch(/  battle manoeuvre  \(Attempt a manoeuvre \(strategy check\): .* Your strategy: [\d.]+ Chance of success: [\d.]+ Major success: \+25% ground advantage Success: \+15% ground advantage Failure: −5% ground advantage Major failure: −15% ground advantage/);
    expect(options).toMatch(/  battle flee  \(Flee: If you flee, they raid too/);
    expect(play('help battle').output).toMatch(/"options battle" says what each move does, and its chances/);
    expect(battle).not.toMatch(/drag|resize/);
    // After the report the raid is answered: it isn't shown again as if it were a new one, and choosing says why not (play test round 4)
    expectOk('battle flee', /The battle is over\. Close the report with: battle close/);
    expect(expectOk('battle close', /^Done\./)).not.toMatch(/Event: bandit raid/);
    expect(expectOk('events')).toMatch(/^Event: bandit raid \(answered, nothing more to choose\)\n/);
    const steps = readFile().steps.length;
    expect(play('choose 1')).toEqual(expect.objectContaining({
        exitCode: 1, output: 'No event is waiting for that: "bandit raid" was answered already: you chose "Fight them off". It only stays until it ends, nothing more to choose',
    }));
    expect(readFile().steps).toHaveLength(steps);
}, 60000);

test('a trade agreement that gives much more than it gets is made, with the warning of the trade screen (question 65)', () => {
    expectOk('new --seed 5 --terrain Farmlands');
    expectOk('read');
    expectOk('preset chieftain');
    expectOk('trade 100 food for 1 research', /^Done\. Warning: You give [\d.]+ times as much as you get: what you give is worth [\d.]+ at the middle prices of your market, and what you get [\d.]+\.\n/);
    expectOk('trade 1 food for 1 research', /^Done\.\n/);
}, 60000);

test('names can be shortened while only one thing fits', () => {
    const options = [{ names: ["Lumberjack's hut"], value: 1 }, { names: ['Library'], value: 2 }, { names: ['Farm', 'farm'], value: 3 }];
    expect(findOption('lumberjack', options, 'building')).toBe(1);
    expect(findOption('LUMBERJACKS HUT', options, 'building')).toBe(1);
    expect(findOption('farm', options, 'building')).toBe(3);
    expect(() => findOption('l', options, 'building')).toThrow(CliError);
    expect(() => findOption('l', options, 'building')).toThrow(/could be: Lumberjack's hut, Library/);
});
