/**
 * logger.test.js
 *
 * The log, and the history of the debug inspector.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { LOG_LEVELS, Logger, LoggerComponent } from './logger';
import { Variable } from './variable/variable';

/** A logger with one message of each level */
function makeLogger() {
    const logger = new Logger();
    Object.entries(LOG_LEVELS).forEach(([name, level]) => logger.log(level, `a ${name} message`, { day: level }));
    return logger;
}
const shown = logger => logger.inGameLog.map(entry => entry.level);

describe('The log', () => {
    test('keeps everything, but the player sees only what is important enough', () => {
        const logger = makeLogger();
        expect(logger.fileLog.map(entry => entry.level)).toEqual([0, 1, 2, 3, 4]);
        expect(shown(logger)).toEqual([1, 2, 3, 4]);
        expect(logger.fileLog[2]).toMatchObject({ message: 'a WARN message', levelName: 'WARN', context: { day: 2 } });
    });

    test('changing the level also changes what is shown of the past, both ways', () => {
        const logger = makeLogger();
        logger.setInGameLogLevel(LOG_LEVELS.GAME_MSG);
        expect(shown(logger)).toEqual([4]);
        logger.log(LOG_LEVELS.ERROR, 'hidden');
        expect(shown(logger)).toEqual([4]);
        logger.setInGameLogLevel(LOG_LEVELS.DEBUG);
        expect(shown(logger)).toEqual([0, 1, 2, 3, 4, 3]);
    });

    test('subscribers hear about what is shown, until they unsubscribe', () => {
        const logger = new Logger();
        const subscriber = jest.fn();
        logger.subscribe(subscriber);
        logger.log(LOG_LEVELS.INFO, 'shown');
        logger.log(LOG_LEVELS.DEBUG, 'not shown');
        expect(subscriber).toHaveBeenCalledTimes(1);
        logger.unsubscribe(subscriber);
        logger.log(LOG_LEVELS.INFO, 'shown');
        expect(subscriber).toHaveBeenCalledTimes(1);
    });

    test('there is one logger for the whole game, and each shortcut has its own level', () => {
        expect(Logger.getLogger()).toBe(Logger.getLogger());
        const start = Logger.getLogger().fileLog.length;
        ['debug', 'info', 'warn', 'error'].forEach(level => Logger[level](level));
        expect(Logger.getLogger().fileLog.slice(start).map(entry => entry.level)).toEqual([0, 1, 2, 3]);
    });
});

describe('The inspector', () => {
    const inspectInOrder = items => {
        const logger = new Logger();
        items.forEach(item => logger.setInspect(item));
        return logger;
    };

    test('"go back" does nothing without history', () => {
        const logger = inspectInOrder(['a']);
        logger.backOne();
        expect(logger.inspect).toBe('a');
    });

    test('"go back" shows the previous object, one at a time, until the first', () => {
        const logger = inspectInOrder(['a', 'b', 'c']);
        ['b', 'a', 'a'].forEach(expected => {
            logger.backOne();
            expect(logger.inspect).toBe(expected);
        });
    });

    test('inspecting the same object twice in a row is one step', () => {
        // A click on a Variable in a tooltip inspects it twice: once for the number, once for the line around it
        const logger = inspectInOrder(['a', 'b', 'b']);
        logger.backOne();
        expect(logger.inspect).toBe('a');
    });

    test('shows the inspected object, and clicking on a part of it inspects that', () => {
        const logger = makeLogger();
        const health = new Variable({ name: 'health', startingValue: 0.5 });
        logger.setInspect({ title: 'Village', health, leader: { title: 'Somebody' } });
        const { unmount } = render(<LoggerComponent logger={logger} />);
        expect(screen.getByText(/Village/)).toBeInTheDocument();
        expect(screen.getByText(/0.5/)).toBeInTheDocument();
        fireEvent.click(screen.getByText(/leader/));
        expect(screen.getByText(/Somebody/)).toBeInTheDocument();
        expect(screen.queryByText(/Village/)).toBeNull();
        fireEvent.click(screen.getByText('WARN'));
        expect(logger.inGameLogLevel).toBe(LOG_LEVELS.WARN);
        unmount();
        expect(logger.subscriptions).toEqual([]);
    });
});
