/**
 * TutorialUI.test.js
 *
 * The examples on the "How to Play" page use real Variables, so they must do what the text next to them says.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { TutorialUI } from './TutorialUI';

test('the arrows of the trending examples fit their text', () => {
    render(<TutorialUI />);
    const getExample = text => screen.getByText(text).parentElement.textContent;
    expect(getExample(/slowly improving/)).toMatch(/Happiness: 0.52.*↑/);
    expect(getExample(/falling quickly/)).toMatch(/Health: 0.49.*↓/);
});

test('the example with nested tooltips can be followed to the innermost number', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {}); // React and MUI complain about tooltips in tests
    render(<TutorialUI />);
    fireEvent.mouseOver(screen.getByText(/GeneralProductivity/));
    const effect = await screen.findByText(/Health effect/);
    expect(screen.getByRole('tooltip')).toHaveTextContent(/Happiness effect: 0.9/);
    fireEvent.mouseOver(effect);
    await waitFor(() => expect(screen.getAllByRole('tooltip')[1]).toHaveTextContent(/Health: 0.58/));
    error.mockRestore();
});

test('it says how long a year and a season are, and to check support after setting rations (open questions 38 and 69)', () => {
    render(<TutorialUI />);
    expect(screen.getByText(/A year is 12 days: 4 seasons \(spring, summer, autumn, winter\) of 3 days each\. People need 1\.5 times the coal in winter, and 0\.5 times in summer/)).toBeInTheDocument();
    expect(screen.getByText(/After setting the rations, check that popular support/)).toBeInTheDocument();
});

test('no typos that testers found (open question 47)', () => {
    const { container } = render(<TutorialUI />);
    expect(container.textContent).not.toMatch(/instantanousely|variables they drift/);
    expect(container.textContent).toMatch(/Some variables drift toward a target rather than changing instantaneously/);
});

test('it warns of bandit raids, and that the kilns burn wood (open questions 83 and 84)', () => {
    const { container } = render(<TutorialUI />);
    expect(container.textContent).toMatch(/Bandits raid settlements from time to time\. Paying them off costs about 0\.8 gold per inhabitant, so keep some gold, or keep some soldiers to fight them/);
    expect(container.textContent).toMatch(/Mind the wood: the charcoal kilns burn it, so keep some after the upgrade for a hunting cabin or a toolmaker/);
});
