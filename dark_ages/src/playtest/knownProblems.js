/**
 * Problems that the checks find, but that have been looked at already, so that only new ones stand out. Each should
 * match as little else as possible. Remove an entry when it is fixed, so that the checks warn if it comes back.
 *
 * `where` says where it is described: "quirk 1.3" is in the catalogue of quirks in game_logic/settlement/knowledge.md,
 * "Known Bugs" is in the knowledge.md of dark_ages, and "here" means that these checks found it.
 */
import { GROWTH_TOO, NEW_NUMBERS, NO_SPACE, POPULATION_FIRST } from './changeChecks';
import { NOT_SETTLED } from './stateChecks';

export const KNOWN_PROBLEMS = [
    {
        id: 'loop did not settle', where: 'Known Bugs, "the game can freeze"',
        description: 'When Variables change each other in a circle, the game stops calculating after some rounds. Up to 10% off is accepted without a report, this is more.',
        matches: ({ check, explanation }) => check === 'outdated value' && explanation.includes(NOT_SETTLED),
    },
    {
        id: 'ration a hair below full', where: 'here',
        description: 'Adding up steps of 0.1 can leave a ration at 0.9999999999999999. Then "more" is allowed, but the change to 1 is too small for Variable to notice, so nothing happens.',
        matches: ({ check, about }) => check === 'action without effect' && /^"changeRation [\w ]+ 0\.\d+"$/.test(about),
    },
    {
        id: 'soldiers disarmed when people leave', where: 'here',
        description: 'If there are more soldiers than people, e.g. after an event killed some or homes were lost, soldiers are disarmed and their weapons go back to the storage. No text says so.',
        matches: ({ check, about }) => check === 'promised cost' && /^change of ([\w ]+ weaponry|[\w ]*(bows|spears|swords)) by "(?!arm |disarm )/.test(about),
    },
    {
        id: 'unlocks a building that is not here', where: 'plans/open_questions.md, 5',
        description: 'Research can unlock a building that the terrain of the settlement doesn\'t have, like the coal pit, and then does nothing.',
        matches: ({ check, about }) => check === 'effect' && about.startsWith('"Unlock '),
    },
    {
        id: 'pop freeze missing in the tooltip', where: 'Known Bugs, "the tooltip of the population change"',
        description: 'On day 0 the tooltip of the population change can miss its line "Maxed with day 1 pop freeze".',
        matches: ({ check, about, expected }) => check === 'outdated tooltip' && about.endsWith('population size change') && expected.includes('pop freeze'),
    },
    {
        id: 'slow day', where: 'Known Bugs, "the game can freeze"',
        description: 'Population, rations, happiness and production can change each other for seconds before the game goes on.',
        matches: ({ check }) => check === 'slow',
    },
    {
        id: 'population changes first', where: 'quirk 4.1',
        description: 'The population changes before the storages and the treasury go to the next day. So who arrives overnight already used goods of the day before, and what the population changes counts for that day: production, trade, rebellion support.',
        matches: ({ check, explanation }) => check === 'day change' && explanation.startsWith(NEW_NUMBERS) && explanation.includes(POPULATION_FIRST),
    },
    {
        id: 'end of the population freeze', where: 'Known Bugs, "Subscriber priority"',
        description: 'The freeze of the population on day 1 ends just before the population changes on day 2, so that change is not what was shown.',
        matches: ({ check, about, day }) => check === 'day change' && about.endsWith('population size internal') && day === 2,
    },
    {
        id: 'growth counted twice', where: 'Known Bugs, ChangePopulationBonus',
        description: 'When an event adds or kills people, the growth of that day is added as well.',
        matches: ({ check, explanation }) => ['effect size', 'promised cost'].includes(check) && explanation.includes(GROWTH_TOO),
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
        id: 'old change of a stock', where: 'Known Bugs, Cumulator',
        description: 'The change behind a stock, e.g. "(+5)", is only calculated again when the stock at the end of the day changes. After paying for something it can stay the same (full, or 0), and then the old change is still there.',
        matches: ({ check }) => check === 'expected change',
    },
    {
        id: 'upgrades destroy goods', where: 'quirks 4.8 and 4.9, here for the missing text',
        description: 'An upgrade destroys the stock of the old product, a downgrade that of the new one. No text says so.',
        matches: ({ check, about, actual, expected }) => check === 'promised cost' && /by "(upgrade|downgrade) /.test(about) && expected === 0 && actual < 0,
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
