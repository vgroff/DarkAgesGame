/**
 * Runs all checks on a game while it is played:
 *
 *   const checker = new GameChecker(game);
 *   const problems = checker.act({ name: 'build farm', isAllowed: true, changes: { wood: -5 } }, () => ...);
 *   const moreProblems = checker.nextDay();
 *   checker.detach();
 *
 * Both return the problems that weren't there before, see problem.js. The checks don't change how the game goes.
 */
import { Logger, LOG_LEVELS } from '../game_logic/logger';
import { Variable } from '../game_logic/UIUtils';
import { BankingRecorder, checkAction, checkDayChange, takeSnapshot } from './changeChecks';
import { EffectTracker } from './effectChecks';
import { countLooseSubscriptions, findVariablesAndModifiers } from './gameObjects';
import { findKnownProblem } from './knownProblems';
import { createProblem } from './problem';
import { STATE_CHECKS } from './stateChecks';
import { checkEventText, checkScreens, checkText, checkVariableTexts } from './textChecks';
import { describeVariable } from './variablePaths';

const MAX_LOOSE_SUBSCRIPTIONS = 40; // More than at the start. Effects that fade need a few, for as long as they last.
const MAX_WORKER_CHANGES = 3000; // In one action or day
const MAX_RECALCULATIONS = 15000; // In one action or day. Normally at most a few thousand.

/**
 * Runs fn, and returns how often a Variable was calculated meanwhile, and which Variables gave up: they kept changing
 * because their change came back to them in a circle, so others may still have one of the earlier values.
 */
function watchVariables(fn) {
    const { _updateValue, _notifyUntilSettled } = Variable.prototype;
    const result = { recalculations: 0, gaveUp: new Set() };
    Variable.prototype._updateValue = function (...args) {
        result.recalculations += 1;
        return _updateValue.apply(this, args);
    };
    Variable.prototype._notifyUntilSettled = function (...args) {
        _notifyUntilSettled.apply(this, args);
        if (this._changedWhileNotifying) result.gaveUp.add(this);
    };
    try {
        fn();
    } finally {
        Object.assign(Variable.prototype, { _updateValue, _notifyUntilSettled });
    }
    return result;
}

export class GameChecker {
    /** @param {boolean} [options.checkScreens] read the whole UI once a day, the slowest check */
    constructor(game, { checkScreens = true } = {}) {
        this.game = game;
        this.checksScreens = checkScreens;
        this.newProblems = [];
        this.seenNow = new Set(); // Keys of the problems of this step
        this.seenBefore = new Set(); // And of the step before, to report something only when it starts
        this.report = props => this._report(props);
        this.recorder = new BankingRecorder(game);
        this.effects = new EffectTracker(game, this.report);
        this.found = findVariablesAndModifiers(game);
        this.gaveUp = new Set(); // Variables that didn't settle in the last action or day, see watchVariables()
        this.maxRecalculations = 0; // In one action or day
        this.workerChanges = 0; // In the action or day that is going on now
        game.settlements.forEach(settlement => this._stopEndlessLoops(settlement));
        this.looseSubscriptions = countLooseSubscriptions(this.found);
        this.subscriptionLimits = new Map(); // Variable -> number at which to report it again
    }
    /** Undo all changes to the methods of the game objects. */
    detach() {
        this.recorder.detach();
        this.effects.detach();
        this.game.settlements.forEach(settlement => { delete settlement.addWorkersToBuilding; });
    }
    /** Settlement.adjustJobs() can go on forever, and then no check could report anything. */
    _stopEndlessLoops(settlement) {
        settlement.addWorkersToBuilding = (...args) => {
            this.workerChanges += 1;
            if (this.workerChanges > MAX_WORKER_CHANGES) throw Error('endless loop of changing workers');
            return Object.getPrototypeOf(settlement).addWorkersToBuilding.apply(settlement, args);
        };
    }

    /** Check the game as it is. act() and nextDay() already do this, so it is only needed at the start. */
    checkNow() {
        return this._collect(() => {
            this.found = findVariablesAndModifiers(this.game);
            this._checkState();
            if (this.checksScreens) checkScreens(this.game, this.report);
        });
    }
    /** Do something as the player, and check what it did. `action` is described at checkAction(). */
    act(action, run) {
        return this._collect(() => {
            const before = takeSnapshot(this.game, this.found);
            this._run(action.name, run);
            this.found = findVariablesAndModifiers(this.game);
            checkAction(this.game, before, action, this.found, this.report);
            this._checkState();
        });
    }
    nextDay() {
        return this._collect(() => {
            const before = takeSnapshot(this.game, this.found);
            this.recorder.start();
            this._run('next day', () => this.game.gameClock.forceTick());
            this.found = findVariablesAndModifiers(this.game);
            checkDayChange(this.game, before, this.recorder, this.report);
            this._checkState();
            if (this.checksScreens) checkScreens(this.game, this.report);
        });
    }

    _collect(fn) {
        this.newProblems = [];
        this.seenNow = new Set();
        fn();
        this.seenBefore = this.seenNow;
        return this.newProblems;
    }
    _report(props) {
        const key = `${props.check}|${props.about}`;
        if (!this.seenBefore.has(key) && !this.seenNow.has(key)) {
            const problem = createProblem({ ...props, day: this.game.gameClock.currentValue });
            this.newProblems.push({ ...problem, known: findKnownProblem(problem, this.game) });
        }
        this.seenNow.add(key);
    }
    /** Run something, and report what it throws or logs as an error. */
    _run(name, fn) {
        const reportError = (actual, explanation) => this.report({ check: 'error', severity: 'error', about: `"${name}"`, actual, expected: 'no error', explanation });
        const { log, warn, error } = console;
        const messages = [];
        console.log = () => {};
        console.warn = console.error = (...args) => messages.push(args.map(arg => arg instanceof Error ? arg.message : String(arg)).join(' '));
        const { fileLog } = Logger.getLogger();
        const logStart = fileLog.length;
        this.gaveUp = new Set();
        this.workerChanges = 0;
        try {
            const { recalculations, gaveUp } = watchVariables(fn);
            this.maxRecalculations = Math.max(this.maxRecalculations, recalculations);
            this.gaveUp = gaveUp;
            if (recalculations > MAX_RECALCULATIONS) {
                this.report({ check: 'slow', severity: 'warning', about: `"${name}"`, actual: `${recalculations} recalculations of Variables`, expected: `at most ${MAX_RECALCULATIONS}` });
            }
            for (const variable of gaveUp) {
                this.report({
                    check: 'endless feedback', severity: 'warning', about: describeVariable(this.game, variable), actual: 'changing in circles', expected: 'settling',
                    explanation: `It stopped at ${variable.currentValue}, and other Variables can be left with another value.`,
                });
            }
        } catch (thrown) {
            reportError(`threw "${thrown.message}"`, (thrown.stack || '').split('\n').slice(1, 4).map(line => line.trim()).join(' '));
        } finally {
            Object.assign(console, { log, warn, error });
        }
        messages.forEach(message => reportError(`logged "${message}"`));
        for (const { level, message } of fileLog.slice(logStart)) {
            checkText(message, 'message log', this.report);
            if (level === LOG_LEVELS.ERROR && !message.startsWith('Game over')) reportError(`logged "${message}"`);
        }
    }
    _checkState() {
        const { game, found, report } = this;
        STATE_CHECKS.forEach(check => check(game, found, report, { isSettled: this.gaveUp.size === 0 }));
        checkVariableTexts(game, found, report);
        this.recorder.attach();
        this.effects.check();
        this._checkSubscriptions();
        game.settlements.flatMap(settlement => settlement.settlementEvents)
            .filter(event => event.isActive() || event.occurrence.battle)
            .forEach(event => checkEventText(event, report));
    }
    /** The number of subscriptions that nothing uses should not keep growing. */
    _checkSubscriptions() {
        for (const [variable, count] of countLooseSubscriptions(this.found)) {
            const start = this.looseSubscriptions.get(variable) || 0;
            const limit = this.subscriptionLimits.get(variable) || start + MAX_LOOSE_SUBSCRIPTIONS;
            if (count <= limit) continue;
            this.subscriptionLimits.set(variable, 2 * count);
            this.report({
                check: 'subscription leak', severity: 'warning', about: describeVariable(this.game, variable),
                actual: `${count} subscriptions that nothing in the game uses`, expected: `about ${start}, as at the start`,
            });
        }
    }
}
