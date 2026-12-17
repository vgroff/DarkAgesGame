/**
 * App.test.js
 *
 * From the first screen into a game and back, and choosing a theme.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import App from './App';
import { Timer } from './game_logic/timer';
import { THEME_LIST } from './game_logic/theme';
import { seededRandom, setUpEnvironment } from './game_logic/settlement/resourceTestHelpers';

setUpEnvironment();
beforeEach(() => {
    localStorage.clear();
    jest.spyOn(Math, 'random').mockImplementation(seededRandom(1)); // So that no event can stop the clock
});

const click = text => fireEvent.click(screen.getByText(text));

function beginTestScenario() {
    click('Custom Scenario');
    click('Begin');
}

test('a new game waits for the player to choose a leader, and one can go back to the first screen', () => {
    render(<App />);
    click('Begin');
    expect(screen.getByText(/Day 1, Spring, Year 1/)).toBeInTheDocument();
    click('▶ Play');
    act(() => { jest.advanceTimersByTime(5000); });
    expect(screen.getByText(/Day 1, Spring, Year 1/)).toBeInTheDocument();
    click('↩ Scenario Select');
    expect(screen.getByText('Begin')).toBeInTheDocument();
    expect(screen.queryByText(/Day 1, Spring/)).toBeNull();
});

const getDay = () => screen.getByText(/, Year 1/).textContent.match(/Day (\d+)/)[1];
/** Two days, and a bit more until the screen is updated */
const wait = () => act(() => { jest.advanceTimersByTime(2200); });
function readMessages() {
    for (let i = 0; i < 10 && screen.queryByText('Close'); i++) {
        click('Close');
        act(() => { jest.advanceTimersByTime(600); });
    }
}

test('time passes after pressing play, and not after pausing', () => {
    render(<App />);
    beginTestScenario();
    readMessages(); // About the harvest. A message stops the clock
    wait();
    expect(getDay()).toBe('1');
    click('▶ Play');
    wait();
    expect(getDay()).toBe('3');
    click('⏸ Pause');
    wait();
    expect(getDay()).toBe('3');
});

test('a game that one leaves does not go on unseen, and the next one starts from day 1', () => {
    const ticks = jest.spyOn(Timer.prototype, 'forceTick');
    const countGameTicks = () => ticks.mock.instances.filter(({ name }) => name === 'Game timer').length;
    render(<App />);
    beginTestScenario();
    readMessages();
    click('▶ Play');
    wait();
    expect(screen.queryByText('Close')).toBeNull();
    expect(countGameTicks()).toBe(2);
    click('↩ Scenario Select');
    wait();
    expect(countGameTicks()).toBe(2);
    beginTestScenario();
    expect(getDay()).toBe('1');
});

test('the tutorial and the research open and close from the side panel', () => {
    render(<App />);
    beginTestScenario();
    click('📖 How to Play');
    expect(screen.getByText('Trending variables')).toBeInTheDocument();
    click('📜 Research');
    expect(screen.queryByText('Trending variables')).toBeNull();
    expect(screen.getByText(/Larger Plough/i)).toBeInTheDocument();
});

test('the chosen theme is used at once, and is still there next time', () => {
    const { container, unmount } = render(<App />);
    beginTestScenario();
    const getBackground = () => container.querySelector('[style*="min-height"]').style.backgroundColor;
    const backgrounds = THEME_LIST.map(({ label }) => {
        click(label);
        return getBackground();
    });
    expect(new Set(backgrounds).size).toBe(THEME_LIST.length);
    unmount();
    const { container: next } = render(<App />);
    beginTestScenario();
    expect(next.querySelector('[style*="min-height"]').style.backgroundColor).toBe(backgrounds[backgrounds.length - 1]);
});

test('day 1 can be started again until the first day has passed', () => {
    render(<App />);
    beginTestScenario();
    readMessages();
    click('↺ Start day 1 again');
    readMessages(); // The harvest again
    expect(getDay()).toBe('1');
    click('🌅 Next Day');
    expect(getDay()).toBe('2');
    expect(screen.queryByText('↺ Start day 1 again')).toBeNull();
});
