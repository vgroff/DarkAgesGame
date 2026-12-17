/**
 * UIBase.test.js
 *
 * Components based on UIBase follow the Variables they show, also when they get different ones, and let go of them.
 */

import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { knownBug, setValue } from './settlement/resourceTestHelpers';
import UIBase from './UIBase';
import { Variable } from './variable/variable';

const makeVariable = value => new Variable({ name: 'test', startingValue: value });
const change = (variable, value) => act(() => { setValue(variable, value); });

class Fixed extends UIBase {
    constructor(props) {
        super(props);
        this.addVariables(props.variables);
    }
    childRender() {
        return <p>{this.props.variables.map(variable => variable.currentValue).join(' ')}</p>;
    }
}

/** Shows what its character has, and another character may be chosen */
class Following extends UIBase {
    constructor(props) {
        super(props);
        this.addVariableGetters([
            { key: 'skill', get: ({ character }) => character.skill },
            { key: 'gold', get: ({ character }) => character.gold },
        ]);
    }
    childRender() {
        const { skill, gold } = this.props.character;
        return <p>{skill.currentValue} {gold.currentValue}</p>;
    }
}

describe('Fixed variables', () => {
    test('each change is shown, until it is unmounted', () => {
        const variables = [makeVariable(1), makeVariable(2)];
        const { unmount } = render(<Fixed variables={variables} />);
        expect(screen.getByText('1 2')).toBeInTheDocument();
        change(variables[0], 5);
        change(variables[1], 6);
        expect(screen.getByText('5 6')).toBeInTheDocument();
        unmount();
        variables.forEach(variable => expect(variable.subscriptions).toEqual([]));
    });

    test('works without any, and they can only be set once', () => {
        render(<Fixed variables={[]} />);
        expect(screen.queryByText('Not Ready')).toBeNull();
        expect(() => new Fixed({ variables: [] }).addVariables([])).toThrow();
    });
});

describe('Variables that depend on the props', () => {
    test('follows the new ones after a change of props, and lets go of the old ones', () => {
        const [first, second] = [1, 3].map(value => ({ skill: makeVariable(value), gold: makeVariable(value + 1) }));
        const { rerender, unmount } = render(<Following character={first} />);
        change(first.gold, 20);
        expect(screen.getByText('1 20')).toBeInTheDocument();
        rerender(<Following character={second} />);
        expect(screen.getByText('3 4')).toBeInTheDocument();
        Object.values(first).forEach(variable => expect(variable.subscriptions).toEqual([]));
        change(second.skill, 30);
        expect(screen.getByText('30 4')).toBeInTheDocument();
        rerender(<Following character={second} />);
        Object.values(second).forEach(variable => expect(variable.subscriptions).toHaveLength(1));
        unmount();
        Object.values(second).forEach(variable => expect(variable.subscriptions).toEqual([]));
    });

    test('follows one that is replaced on the same object, after the next update', () => {
        const character = { skill: makeVariable(1), gold: makeVariable(2) };
        const { rerender } = render(<Following character={character} />);
        character.skill = makeVariable(7);
        rerender(<Following character={character} />);
        change(character.skill, 8);
        expect(screen.getByText('8 2')).toBeInTheDocument();
    });

    knownBug('something that a character does not have is simply not shown', () => {
        // It keeps trying to subscribe to the missing one, until React gives up. No component does this now
        class Optional extends Following {
            childRender() {
                return <p>{this.props.character.skill.currentValue} and no gold</p>;
            }
        }
        const error = jest.spyOn(console, 'error').mockImplementation(() => {});
        try {
            expect(() => render(<Optional character={{ skill: makeVariable(1) }} />)).not.toThrow();
            expect(screen.getByText('1 and no gold')).toBeInTheDocument();
        } finally {
            error.mockRestore();
        }
    });
});
