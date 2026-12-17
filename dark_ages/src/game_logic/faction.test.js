/**
 * faction.test.js
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Game from './game';
import { FactionComponent } from './character';

beforeAll(() => {
    global.URL.createObjectURL = () => 'blob:mock';
    global.URL.revokeObjectURL = () => {};
    jest.useFakeTimers();
});
afterAll(() => {
    jest.useRealTimers();
});
beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
    jest.restoreAllMocks();
});

function makeGame(scenario = {}) {
    return new Game({
        id: 'factionUnitTest', startingPopulation: 40, startingTreasury: 100, skipTraitSelection: true,
        legitimacyBonus: 2, eventBanUntilDay: 1e9, ...scenario,
    });
}

describe('FactionComponent', () => {
    test('privileges stay between none and the highest level', () => {
        const { faction } = makeGame().playerCharacter;
        const getNums = () => faction.privileges.map(privilege => privilege.num);
        const { rerender } = render(<FactionComponent faction={faction} />);
        const click = (label, index) => {
            fireEvent.click(screen.getAllByText(label)[index]);
            rerender(<FactionComponent faction={faction} />);
        };
        expect(getNums()).toEqual([4, 0, 0]);
        click('-', 1);
        expect(getNums()).toEqual([4, 0, 0]);
        click('-', 0);
        click('-', 0);
        click('+', 1);
        click('+', 1); // There is only one level of citizen privileges
        expect(getNums()).toEqual([2, 1, 0]);
    });
});
