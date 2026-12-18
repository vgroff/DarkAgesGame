/**
 * variable_display.test.js
 *
 * What the player sees of a Variable: the number itself, and in its tooltip where it comes from.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { setValue } from '../settlement/resourceTestHelpers';
import { Timer } from '../timer';
import { Cumulator, CumulatorComponent } from './cumulator';
import { addition, division, max, min, multiplication, subtraction, VariableModifier } from './modifier';
import { TrendingVariable, TrendingVariableComponent } from './trendingVariable';
import { Variable, VariableComponent } from './variable';

const make = (name, startingValue, props) => new Variable({ name, startingValue, ...props });
const modifier = (variable, type) => new VariableModifier({ variable, type, customPriority: [min, max].includes(type) ? 50 : undefined });
const makeClock = () => new Timer({ name: 'clock', every: 1000 });
const getTooltip = variable => variable.explanations.map(explanation => explanation.text || explanation).join('\n');
const change = (variable, value) => act(() => { setValue(variable, value); });
const getText = element => element.textContent.replace(/📌/g, '');

// MUI and React complain about tooltips in tests
beforeEach(() => { jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); });

describe('The number', () => {
    test('is shown with its name, owner and maximum, and follows every change', () => {
        const farmers = make('farmers', 3, { owner: { name: 'Farm' }, max: make('limit', 9) });
        const { container, unmount } = render(<VariableComponent variable={farmers} showMax={true} />);
        expect(getText(container)).toBe("Farm's farmers: 3/9");
        change(farmers, 4.12345);
        expect(getText(container)).toMatch(/: 4.12\d*\/9$/);
        unmount();
        expect(farmers.subscriptions).toEqual([]);
    });

    test('names its owner as the player sees it, with a possessive that fits', () => {
        // Seen in a play test: "Mud Huts's building size" for Wooden Huts, and "Roads's filled jobs"
        const roads = { name: 'Roads', displayName: 'Dirt Paths' };
        const workers = make('filled jobs', 3, { owner: roads });
        expect(getText(render(<VariableComponent variable={workers} />).container)).toBe("Dirt Paths' filled jobs: 3");
        expect(getText(render(<VariableComponent variable={make('size', 2, { owner: { name: 'Farm' } })} />).container)).toBe("Farm's size: 2");
        const total = make('total', 1, { modifiers: [modifier(workers, addition)] });
        expect(getTooltip(total)).toContain("Added Dirt Paths' filled jobs: 3");
    });

    test('can leave out the name and the owner', () => {
        const farmers = make('farmers', 3, { owner: { name: 'Farm' } });
        expect(getText(render(<VariableComponent variable={farmers} showOwner={false} />).container)).toBe('Farmers: 3');
        expect(getText(render(<VariableComponent variable={farmers} showName={false} showOwner={false} />).container)).toBe('3');
    });

    test('a Cumulator also shows the change of today', () => {
        const clock = makeClock();
        const gold = new Cumulator({ name: 'gold', startingValue: 10, timer: clock });
        const income = make('income', 5);
        gold.addModifier(modifier(income, addition));
        const { container } = render(<CumulatorComponent variable={gold} />);
        expect(getText(container)).toContain('15(+5)');
        change(income, -2);
        expect(getText(container)).toContain('8(-2)');
        act(() => { clock.forceTick(); });
        expect(getText(container)).toContain('6(-2)');
    });

    test('a TrendingVariable also shows where it is going to', () => {
        const clock = makeClock();
        const target = make('target', 0.5);
        const mood = new TrendingVariable({ name: 'mood', startingValue: 0, modifiers: [modifier(target, addition)], timer: clock, trendingRoundTo: 3, trendingUpSpeed: 0.25, trendingDownSpeed: 0.5, smallestTrend: 0.001 });
        const { container } = render(<TrendingVariableComponent variable={mood} />);
        expect(getText(container)).toContain('0.5 (→0.5)');
        change(target, 0.1);
        expect(getText(container)).toContain('0.3 (↓0.1)');
        act(() => { clock.forceTick(); });
        change(target, 0.7);
        expect(getText(container)).toContain('0.4 (↑0.7)');
    });

    test('the arrow of a TrendingVariable points from the value to where it is going, not the way it went today', () => {
        // Seen in a play test: "0.44 (↑0.437)". It had risen today, and was so close to the target that it got there at once
        const clock = makeClock();
        const target = make('target', 0.5);
        const mood = new TrendingVariable({ name: 'mood', startingValue: 0, modifiers: [modifier(target, addition)], timer: clock, trendingRoundTo: 3, trendingUpSpeed: 0.5, trendingDownSpeed: 0.5, smallestTrend: 0.01 });
        act(() => { clock.forceTick(); });
        const { container } = render(<TrendingVariableComponent variable={mood} />);
        change(target, 0.505);
        expect(mood.trendingChange).toBeGreaterThan(0);
        expect(mood.currentValue).toBe(0.505);
        expect(getText(container)).toContain('(→0.505)');
        change(target, 0.6); // From 0.5 halfway to 0.6
        expect(getText(container)).toContain('0.55 (↑0.6)');
        change(target, 0.3);
        expect(getText(container)).toContain('0.4 (↓0.3)');
    });

    test('the tooltip of a TrendingVariable says that its lines add up to the target, and how far it gets today', () => {
        const clock = makeClock();
        const target = make('target', 0.5);
        const mood = new TrendingVariable({ name: 'mood', startingValue: 0, modifiers: [modifier(target, addition)], timer: clock, trendingRoundTo: 3, trendingUpSpeed: 0.25, trendingDownSpeed: 0.5, smallestTrend: 0.001 });
        act(() => { clock.forceTick(); });
        change(target, 0.1);
        const lines = mood.abridgedExplanations.map(explanation => explanation.text || explanation);
        expect(lines).toContain('Together these make 0.1, where it is heading');
        expect(lines).toContain('Today it goes 50% of the way there, from 0.5 to 0.3');
        change(target, 0.5);
        expect(mood.abridgedExplanations.map(explanation => explanation.text || explanation).join('\n')).not.toMatch(/heading/);
    });

    test('is that of the new Variable when it gets another one, and no longer follows the old one', () => {
        // E.g. after choosing another settlement or leader
        const clock = makeClock();
        const makers = [
            [VariableComponent, make],
            [CumulatorComponent, (name, startingValue) => new Cumulator({ name, startingValue, timer: clock })],
            [TrendingVariableComponent, (name, startingValue) => new TrendingVariable({ name, startingValue, timer: clock, trendingRoundTo: 3, trendingSpeed: 1, smallestTrend: 0.001 })],
        ];
        makers.forEach(([Component, makeOne]) => {
            const [first, second] = [makeOne('first', 1), makeOne('second', 2)];
            const { container, rerender, unmount } = render(<Component variable={first} />);
            rerender(<Component variable={second} />);
            expect(getText(container)).toMatch(/^Second: 2/);
            change(second, 3);
            expect(getText(container)).toMatch(/^Second: 3/);
            expect(first.subscriptions).toEqual([]);
            unmount();
            expect(second.subscriptions).toEqual([]);
        });
    });
});

describe('The tooltip', () => {
    async function openTooltip(variable, props) {
        render(<div data-testid="number"><VariableComponent variable={variable} {...props} /></div>);
        fireEvent.mouseOver(screen.getByTestId('number').querySelector('[aria-label], span'));
        return screen.findByRole('tooltip');
    }

    test('names the base value and everything that changes it, each with its own value', async () => {
        const health = make('health', 0.5);
        const total = make('productivity', 2, { modifiers: [modifier(make('tools', 1), addition), modifier(health, multiplication)] });
        const tooltip = await openTooltip(total);
        ['Init base value: 2', 'Tools: 1', 'Health: 0.5'].forEach(text => expect(getText(tooltip)).toContain(text));
        change(health, 0.25);
        expect(getText(tooltip)).toContain('Health: 0.25');
    });

    test('a number in it has a tooltip of its own, so that every cause can be traced', async () => {
        const health = make('health', 0.5, { modifiers: [modifier(make('herbs', 0.1), addition)] });
        const tooltip = await openTooltip(make('productivity', 2, { modifiers: [modifier(health, multiplication)] }));
        expect(getText(tooltip)).not.toContain('Herbs');
        fireEvent.mouseOver(screen.getByText(/Health/));
        expect(await screen.findByText(/Herbs/)).toBeInTheDocument();
    });

    test('its steps lead exactly to the number that is shown, whatever changes', () => {
        // Work out the number by hand from what the tooltip says
        const calculate = variable => variable.explanations.slice(1).reduce((value, { type, variable: cause, text }) => {
            if (!cause) return Number(text.match(/(?:max|min) value is (.*)/)[1]);
            const amount = cause.currentValue;
            return { [addition]: value + amount, [subtraction]: value - amount, [multiplication]: value * amount, [division]: value / amount,
                [min]: Math.min(value, amount), [max]: Math.max(value, amount) }[type];
        }, variable.baseValue);
        const causes = [addition, subtraction, multiplication, division, min, max].map((type, i) => [type, make(`cause ${i}`, i + 2)]);
        const total = make('total', 5, { max: make('limit', 6), modifiers: causes.map(([type, variable]) => modifier(variable, type)) });
        expect(calculate(total)).toBeCloseTo(total.currentValue);
        causes.forEach(([, variable]) => [1, 20].forEach(value => {
            setValue(variable, value);
            expect(calculate(total)).toBeCloseTo(total.currentValue);
        }));
    });
});

describe('Numbers that are not updated', () => {
    test('the tooltip has the new base value, also when the result stays the same', () => {
        // E.g. the player changes how much to buy while bankrupt, which makes it 0 either way
        const amount = make('amount', 5, { modifiers: [modifier(make('can pay', 0), multiplication)] });
        amount.setNewBaseValue(8, 'chosen by player');
        expect(getTooltip(amount)).toMatch(/^chosen by player\nMultiplied by can pay/);
        amount.setNewBaseValue(8, 'chosen again');
        expect(getTooltip(amount)).toMatch(/^chosen again\nMultiplied by can pay/);
    });

    test('the change of today is right when a Cumulator is at its maximum', () => {
        const store = new Cumulator({ name: 'store', startingValue: 90, max: make('size', 100), timer: makeClock() });
        store.addModifier(modifier(make('production', 50), addition));
        expect(store.expectedChange).toBe(10);
        setValue(store, 95);
        expect(store.currentValue).toBe(100);
        expect(store.expectedChange).toBe(5);
    });

    test('the change of today is right for a Cumulator that is made with modifiers', () => {
        const store = new Cumulator({ name: 'store', startingValue: 5, modifiers: [modifier(make('production', 2), addition)], timer: makeClock() });
        expect(store.currentValue).toBe(7);
        expect(store.expectedChange).toBe(2);
    });

    test('a TrendingVariable with one speed for both directions also rises slowly', () => {
        const clock = makeClock();
        const target = make('target', 0.2);
        const mood = new TrendingVariable({ name: 'mood', startingValue: 0, modifiers: [modifier(target, addition)], timer: clock, trendingRoundTo: 3, trendingSpeed: 0.1, smallestTrend: 0.001 });
        setValue(target, 0.1);
        expect(mood.currentValue).toBeCloseTo(0.19);
        clock.forceTick();
        setValue(target, 0.8);
        expect(mood.currentValue).toBeCloseTo(0.9 * 0.19 + 0.1 * 0.8);
    });
});
