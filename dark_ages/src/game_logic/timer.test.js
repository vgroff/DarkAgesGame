/**
 * timer.test.js
 *
 * Starting, pausing and forcing the clock to stop. Uses fake time, so nothing really waits.
 */

import Game from './game';
import { coalNeedFactors, daysInSeason, daysInYear, nextSeason, seasonOfClock, seasons, seasonToTempFactor } from './seasons';
import { seasonCountdownText } from './hud';
import { setUpEnvironment } from './settlement/resourceTestHelpers';
import { Timer } from './timer';

setUpEnvironment();

const makeTimer = () => new Timer({ name: 'test timer', every: 100, meaning: 'days' });
const wait = ticks => jest.advanceTimersByTime(100 * ticks);

describe('Running', () => {
    test('counts only between start and stop, and starting twice does not make it faster', () => {
        const timer = makeTimer();
        wait(3);
        expect(timer.currentValue).toBe(0);
        timer.startTimer();
        timer.startTimer();
        wait(3);
        expect(timer.currentValue).toBe(3);
        timer.stopTimer();
        expect(timer.isRunning()).toBe(false);
        wait(3);
        expect(timer.currentValue).toBe(3);
        timer.startTimer();
        wait(1);
        expect(timer.currentValue).toBe(4);
        timer.stopTimer();
    });

    test('tells subscribers about every tick, with the translated time already updated', () => {
        const timer = makeTimer();
        const seen = [];
        timer.subscribe(() => { seen.push([timer.currentValue, timer.translatedTime.text]); });
        timer.forceTick();
        timer.forceTick();
        expect(seen).toEqual([[1, '1 time units'], [2, '2 time units']]);
    });

    test('a killed timer is silent', () => {
        const timer = makeTimer();
        const subscriber = jest.fn();
        timer.subscribe(subscriber);
        timer.startTimer();
        timer.killTimer();
        wait(3);
        expect(timer.currentValue).toBe(0);
        timer.forceTick();
        expect(subscriber).not.toHaveBeenCalled();
    });
});

describe('Forced stops', () => {
    test('a running timer waits, and goes on by itself afterwards', () => {
        const timer = makeTimer();
        timer.startTimer();
        timer.forceStopTimer('choose');
        wait(3);
        timer.forceTick();
        expect(timer.currentValue).toBe(0);
        timer.unforceStopTimer('choose');
        wait(2);
        expect(timer.currentValue).toBe(2);
        timer.stopTimer();
    });

    test('a timer that was not running cannot start, and does not start by itself afterwards', () => {
        const timer = makeTimer();
        timer.forceStopTimer('choose');
        timer.startTimer();
        wait(3);
        expect(timer.isRunning()).toBe(false);
        timer.unforceStopTimer('choose');
        wait(3);
        expect(timer.currentValue).toBe(0);
        timer.forceTick();
        expect(timer.currentValue).toBe(1);
    });

    test('it waits for every reason, also for the same one twice', () => {
        const timer = makeTimer();
        ['a', 'b', 'b'].forEach(reason => timer.forceStopTimer(reason));
        ['b', 'a', 'something else', 'b'].forEach(reason => {
            expect(timer.isForceStopped()).toBe(true);
            timer.unforceStopTimer(reason);
        });
        expect(timer.isForceStopped()).toBe(false);
    });

    test('a running timer goes on by itself after two forced stops at the same time', () => {
        const timer = makeTimer();
        timer.startTimer();
        timer.forceStopTimer('a');
        timer.forceStopTimer('b');
        timer.unforceStopTimer('a');
        wait(2);
        expect(timer.currentValue).toBe(0);
        timer.unforceStopTimer('b');
        wait(2);
        expect(timer.currentValue).toBe(2);
        timer.stopTimer();
        wait(2);
        expect(timer.currentValue).toBe(2);
    });

    test('lifting a stop that was never there does not make a running timer faster', () => {
        // It used to start again without stopping first, so it ticked twice as often, and pausing only stopped one of the two
        const timer = makeTimer();
        timer.startTimer();
        timer.unforceStopTimer('never stopped');
        wait(3);
        expect(timer.currentValue).toBe(3);
        timer.stopTimer();
        wait(3);
        expect(timer.currentValue).toBe(3);
    });
});

describe('The calendar', () => {
    test('a year has every season once, in order and equally long', () => {
        const { gameClock } = new Game();
        gameClock.clearSubscriptions(); // Only the calendar itself
        gameClock.forceStops = [];
        for (let date = 0; date < 3 * daysInYear; date++) {
            const day = date % daysInYear;
            const season = seasons[Math.floor(day / (daysInYear / seasons.length))];
            const year = Math.floor(date / daysInYear) + 1;
            expect(gameClock.translatedTime).toMatchObject({ day: day + 1, season, year });
            expect(gameClock.translatedTime.text.toLowerCase()).toBe(`day ${day + 1}, ${season}, year ${year}`);
            gameClock.forceTick();
        }
    });

    test('summer is warm, winter cold, and the rest in between', () => {
        const factors = Object.fromEntries(seasons.map(season => [season, seasonToTempFactor(season)]));
        expect(factors.summer).toBeGreaterThan(factors.spring);
        expect(factors.winter).toBeLessThan(factors.autumn);
        expect(factors.spring).toBe(factors.autumn);
        expect(Object.values(factors).reduce((a, b) => a + b)).toBe(0);
        expect(() => seasonToTempFactor('monsoon')).toThrow();
    });

    test('the next season and the days until it agree with the calendar (open question 38)', () => {
        const { gameClock } = new Game();
        gameClock.clearSubscriptions();
        gameClock.forceStops = [];
        expect(daysInSeason).toBe(3);
        for (let date = 0; date < 2 * daysInYear; date++) {
            const { season, inDays } = nextSeason(date);
            expect(seasonOfClock(date)).toBe(gameClock.translatedTime.season);
            expect(seasonOfClock(date + inDays)).toBe(season);
            expect(seasonOfClock(date + inDays - 1)).toBe(gameClock.translatedTime.season);
            gameClock.forceTick();
        }
        expect([0, 1, 2, 6, 11].map(seasonCountdownText)).toEqual(['Summer in 3 days', 'Summer in 2 days', 'Summer tomorrow', 'Winter in 3 days', 'Spring tomorrow']);
    });

    test('people need 1.5 times the coal in winter and half in summer, and the tooltip says why', () => {
        expect(seasons.map(season => coalNeedFactors[season].currentValue)).toEqual([1, 0.5, 1, 1.5]);
        const game = new Game();
        const coal = game.settlements[0].popDemands.coal.idealAmount;
        for (let date = 0; date < daysInYear; date++) {
            expect(coal.baseValue).toBe(coalNeedFactors[game.gameClock.translatedTime.season].currentValue);
            game.gameClock.forceStops = [];
            game.gameClock.forceTick();
        }
    });
});
