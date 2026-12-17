/**
 * Problems that the checks find, but that have been looked at already, so that only new ones stand out. Each should
 * match as little else as possible. Remove an entry when it is fixed, so that the checks warn if it comes back.
 *
 * `where` says where it is described: "quirk 1.3" is in the catalogue of quirks in game_logic/settlement/knowledge.md,
 * "Known Bugs" is in the knowledge.md of dark_ages, and "here" means that these checks found it.
 */
import { NEW_NUMBERS } from './changeChecks';
import { NOT_SETTLED } from './stateChecks';

export const KNOWN_PROBLEMS = [
    {
        id: 'undefined in tooltip', where: 'quirk 3.7',
        description: 'After building or researching something, the tooltip of the stock says "Turn start + undefined".',
        matches: ({ check, actual }) => check === 'broken text' && actual.includes('Turn start + undefined'),
    },
    {
        id: 'income of the next day', where: 'quirk 1.3',
        description: 'The treasury goes to the next day after the storages, so it gets the market income of the next day.',
        matches: ({ check }) => check === 'money conservation',
    },
    {
        id: 'numbers of the next day', where: 'quirks 1.4 and 4.1',
        description: 'New inhabitants, happiness, health, seasons and events of the new day already count when the goods of the old day are added up.',
        matches: ({ check, explanation }) => check === 'day change' && explanation.includes(NEW_NUMBERS),
    },
    {
        id: 'lost output', where: 'quirks 1.1 and 1.2',
        description: 'If an input runs out, the buildings have used it up but their output of that day is lost.',
        matches: ({ check, about }) => check === 'input without output' && about.includes('at the end of the day'),
    },
    {
        id: 'endless feedback', where: 'here, and quirks 2.1 to 2.3 and two Known Bugs (slow days, flipping population)',
        description: 'If food or coal is short, rations, happiness, health, productivity, production and population change each other in a circle, and jump between values instead of settling. '
            + 'Variable gives up after 10 rounds. That leaves others with an outdated value, up to some percent off until something changes, and can take very long.',
        matches: ({ check, explanation }) => check === 'endless feedback' || check === 'slow' || (check === 'outdated value' && explanation.endsWith(NOT_SETTLED)),
    },
    {
        id: 'growth counted twice', where: 'Known Bugs, ChangePopulationBonus',
        description: 'When an event adds or kills people, the growth of that day is added as well.',
        matches: ({ check, about, actual, expected }) => ['effect size', 'promised cost'].includes(check) && /^(population change|change of population)/.test(about)
            && typeof expected === 'number' && expected !== 0 && Math.abs(actual - expected) < Math.max(1, 0.05 * Math.abs(expected)),
    },
    {
        id: 'tooltip not refreshed', where: 'here',
        description: 'The lines of a tooltip are only made again when the value or the number of lines changes. So they can be old, or miss something that is cancelled out (e.g. times 0, or a limit).',
        matches: ({ check }) => check === 'outdated tooltip',
    },
    {
        id: 'effects multiply each other', where: 'here',
        description: 'Modifiers of happiness, health, legitimacy and the skills are applied in the order in which they were added. So "changed by 0.2" is multiplied by what comes after it, and "changed by -5%" is only 5% of what came before it.',
        matches: ({ check, about }) => check === 'effect size' && /^effect of .* on (\S+ \d\/)?(leader\/)?(happiness|health|local legitimacy|legitimacy|strategy|diplomacy|administration)( in %)?$/.test(about),
    },
    {
        id: 'two coal mines', where: 'here',
        description: 'Every settlement has a coal mine, and the Mountains add another one. Looking it up by name only finds the first, so bonuses for the maximum size and the like work differently for the two.',
        matches: ({ check, about }) => check === 'building' && about.endsWith('coal mine'),
    },
];

/** The id of the known problem that this is, or null. */
export function findKnownProblem(problem, game) {
    const known = KNOWN_PROBLEMS.find(({ matches }) => matches(problem, game));
    return known ? known.id : null;
}
