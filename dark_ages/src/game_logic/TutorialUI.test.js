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
