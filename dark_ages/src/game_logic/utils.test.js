/**
 * utils.test.js
 *
 * Helpers for text, numbers, tooltips and themes.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { getTheme, THEME_LIST, ThemeContext, useTheme } from './theme';
import { withSeededRandom } from './settlement/resourceTestHelpers';
import { CustomTooltip, HTMLTooltip, describeChange, percentagize, randomRange, roundNumber, titleCase } from './utils';
import { Variable } from './variable/variable';

describe('Text and numbers', () => {
    test('a change says Decrease when it makes something smaller', () => {
        expect(describeChange('food production', 0.85)).toBe('Decrease food production by 15%');
        expect(describeChange('food production', 1.2)).toBe('Increase food production by 20%');
        expect(describeChange('legitimacy', -0.1, false)).toBe('Decrease legitimacy by 0.1');
        expect(describeChange('legitimacy', 0.25, false)).toBe('Increase legitimacy by 0.25');
    });
    test('titleCase changes only the first letter', () => {
        expect(titleCase("lumberjack's hut (Iron)")).toBe("Lumberjack's hut (Iron)");
    });

    test('roundNumber rounds to 3 decimals or as many as asked, without trailing zeros', () => {
        expect(roundNumber(1.23456)).toBe(1.235);
        expect(roundNumber(-1.23456, 1)).toBe(-1.2);
        expect(`${roundNumber(2.0001, 2)}`).toBe('2');
        expect(roundNumber(17.6, 0)).toBe(18);
    });

    test('roundNumber warns about a missing number instead of showing it', () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        [undefined, null, NaN].forEach(value => expect(roundNumber(value)).toBe(0));
        expect(warn).toHaveBeenCalledTimes(3);
        warn.mockRestore();
    });

    test('percentagize turns a factor into the percentage that it changes something by', () => {
        expect([1.05, 1, 0.925, 2].map(percentagize)).toEqual(['5', '0', '-7.5', '100']);
    });

    test('randomRange uses the whole range and nothing else', () => {
        const numbers = withSeededRandom(1, () => [...Array(5000)].map(() => randomRange(-2, 3)));
        const [lowest, highest] = [Math.min(...numbers), Math.max(...numbers)];
        expect(lowest).toBeGreaterThanOrEqual(-2);
        expect(lowest).toBeLessThan(-1.98);
        expect(highest).toBeLessThan(3);
        expect(highest).toBeGreaterThan(2.98);
        expect(numbers.reduce((a, b) => a + b) / numbers.length).toBeCloseTo(0.5, 1);
    });
});

describe('Themes', () => {
    const Title = () => {
        const { label, colors } = useTheme();
        return <p style={{ color: colors.textPrimary }}>{label}</p>;
    };

    test('every theme has the same colours, so that none is missing after switching', () => {
        const getColours = theme => Object.keys(theme.colors).sort();
        expect(new Set(THEME_LIST.map(theme => theme.id)).size).toBe(THEME_LIST.length);
        THEME_LIST.forEach(theme => {
            expect(getTheme(theme.id)).toBe(theme);
            expect(getColours(theme)).toEqual(getColours(THEME_LIST[0]));
            Object.values(theme.colors).forEach(colour => expect(colour).toBeTruthy());
        });
    });

    test('an unknown theme, e.g. an old one that was saved, gives the same as none', () => {
        render(<Title />);
        expect(screen.getByText(getTheme('no longer exists').label)).toBeInTheDocument();
    });

    test('components get the theme that is chosen', () => {
        const theme = THEME_LIST[THEME_LIST.length - 1];
        render(<ThemeContext.Provider value={theme}><Title /></ThemeContext.Provider>);
        expect(screen.getByText(theme.label)).toBeInTheDocument();
    });
});

describe('Tooltips', () => {
    // React and MUI complain about tooltips in tests (no act(), and pinning makes them "controlled")
    beforeEach(() => { jest.spyOn(console, 'error').mockImplementation(() => {}); });
    afterEach(() => { console.error.mockRestore(); });
    const isGone = async text => waitFor(() => expect(screen.queryByText(text)).toBeNull());

    test('open on hover, close after, and stay open when pinned until a click somewhere else', async () => {
        render(<div><HTMLTooltip title={<i>explanation</i>}><b>number</b></HTMLTooltip><p>elsewhere</p></div>);
        expect(screen.queryByText('explanation')).toBeNull();
        fireEvent.mouseOver(screen.getByText('number'));
        expect(await screen.findByText('explanation')).toBeInTheDocument();
        fireEvent.mouseLeave(screen.getByText('number'));
        await isGone('explanation');

        fireEvent.mouseOver(screen.getByText('number'));
        await screen.findByText('explanation');
        fireEvent.click(screen.getByText('📌'));
        fireEvent.mouseLeave(screen.getByText('number'));
        fireEvent.mouseDown(screen.getByText('explanation'));
        await new Promise(resolve => setTimeout(resolve, 50));
        expect(screen.getByText('explanation')).toBeInTheDocument();
        fireEvent.mouseDown(screen.getByText('elsewhere'));
        await isGone('explanation');
    });

    test('pinning a tooltip inside another one pins both', async () => {
        const inner = <HTMLTooltip title="inner explanation" pinOnClick={true}><i>inner number</i></HTMLTooltip>;
        render(<HTMLTooltip title={inner}><b>outer number</b></HTMLTooltip>);
        fireEvent.mouseOver(screen.getByText('outer number'));
        fireEvent.mouseOver(await screen.findByText('inner number'));
        await screen.findByText('inner explanation');
        fireEvent.click(screen.getByText('inner number'));
        fireEvent.mouseLeave(screen.getByText('inner number'));
        fireEvent.mouseLeave(screen.getByText('outer number'));
        await new Promise(resolve => setTimeout(resolve, 50));
        expect(screen.getByText('inner number')).toBeInTheDocument();
        expect(screen.getByText('inner explanation')).toBeInTheDocument();
    });

    test('CustomTooltip shows texts and Variables, and refuses anything else', async () => {
        const items = ['a text', { text: 'a red text', style: { color: 'red' } }, new Variable({ name: 'health', startingValue: 0.5 })];
        render(<CustomTooltip items={items}><b>number</b></CustomTooltip>);
        fireEvent.mouseOver(screen.getByText('number'));
        expect(await screen.findByText('a text')).toBeInTheDocument();
        expect(screen.getByText('a red text')).toHaveStyle({ color: 'red' });
        expect(screen.getByText(/0.5/)).toBeInTheDocument();
        expect(() => CustomTooltip({ items: [{}] })).toThrow();
    });
});
