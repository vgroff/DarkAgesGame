/**
 * Problems that the checks find, but that have been looked at already, so that only new ones stand out. Each should
 * match as little else as possible. Remove an entry when it is fixed, so that the checks warn if it comes back.
 *
 * `where` says where it is described: "quirk 1.3" is in the catalogue of quirks in game_logic/settlement/knowledge.md,
 * "Known Bugs" is in the knowledge.md of dark_ages, and "here" means that these checks found it.
 */
import { GROWTH_TOO, NEW_NUMBERS, NO_SPACE } from './changeChecks';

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
        id: 'slow day', where: 'Known Bugs, "the game can freeze"',
        description: 'Population, rations, happiness and production can change each other for seconds before the game goes on.',
        matches: ({ check }) => check === 'slow',
    },
    {
        id: 'growth counted twice', where: 'Known Bugs, ChangePopulationBonus',
        description: 'When an event adds or kills people, the growth of that day is added as well.',
        matches: ({ check, explanation }) => ['effect size', 'promised cost'].includes(check) && explanation.includes(GROWTH_TOO),
    },
    {
        id: 'tooltip not refreshed', where: 'here',
        description: 'The lines of a tooltip are only made again when the value or the number of lines changes. So they can be old, or miss something that is cancelled out (e.g. times 0, or a limit).',
        matches: ({ check }) => check === 'outdated tooltip',
    },
    {
        id: 'effects multiply each other', where: 'here',
        description: 'Modifiers of happiness, health, legitimacy, the skills, the trade factor and the wanted rations are applied in the order in which they were added. So "changed by 0.2" is multiplied by what comes after it, and "changed by -5%" is only 5% of what came before it.',
        matches: ({ check, about }) => check === 'effect size' && /^effect of .* on (\S+ \d\/)?(leader\/)?(happiness|health|local legitimacy|legitimacy|strategy|diplomacy|administration|trade factor|rations\/[\w ]+\/ideal)( in %)?$/.test(about),
    },
    {
        id: 'two coal mines', where: 'here',
        description: 'Every settlement has a coal mine, and the Mountains add another one. Looking it up by name only finds the first one, so an event that changes the size of the coal mine only changes that one.',
        matches: ({ check, about }) => check === 'building' && about.endsWith('coal mine'),
    },
    {
        id: 'negative population', where: 'here',
        description: 'Events can kill more people than there are, or someone starves from a population of almost 0.',
        matches: ({ check, about, actual, expected }) => ['people', 'army'].includes(check)
            && ((about.endsWith('population') && actual < 0) || (about.endsWith('housed + homeless') && expected < 0) || /the population, -/.test(expected)),
    },
    {
        id: 'old change of a stock', where: 'here',
        description: 'The change behind a stock, e.g. "(+5)", is only calculated again when the stock at the end of the day changes. After paying for something it can stay the same (full, or 0), and then the old change is still there.',
        matches: ({ check }) => check === 'expected change',
    },
    {
        id: 'starting goods not shared out', where: 'here',
        description: 'The goods that a scenario starts with do not count yet for the rations and buildings of the first day.',
        matches: ({ check, day }) => check === 'shares of goods' && day === 0,
    },
    {
        id: 'goods lost without saying so', where: 'quirks 4.8 and 4.9, here for the missing text',
        description: 'What does not fit in the storage is lost, e.g. after a downgrade, or the weapon of a soldier who is disarmed. No text says so.',
        matches: ({ check, explanation }) => check === 'promised cost' && explanation.includes(NO_SPACE),
    },
];

/** The id of the known problem that this is, or null. */
export function findKnownProblem(problem, game) {
    const known = KNOWN_PROBLEMS.find(({ matches }) => matches(problem, game));
    return known ? known.id : null;
}
