/**
 * Names for Variables that a person can read and type, such as "happiness" or "buildings/farm/productivity".
 *
 * The first settlement has no prefix, the others start with their name ("village 2/happiness"). Capitals, spaces and
 * punctuation don't matter, and both the name in the code ("population size external") and the one on screen
 * ("population size") work. A path can go on into the tooltip: "happiness/happiness from food".
 */
import { Variable } from '../game_logic/UIUtils';
import { AbstractModifier } from '../game_logic/variable/modifier';
import { readTooltip } from './tooltip';

const simplify = text => String(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const splitCamelCase = text => text.replace(/^_/, '').replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase();

/**
 * The Variables that are properties of an object.
 * @returns {{ path: string, aliases: string[], variable: Variable }[]}
 */
function readVariables(prefix, object) {
    return Object.entries(object).flatMap(([key, value]) => {
        const variable = value instanceof AbstractModifier ? value.variable : value;
        if (!(variable instanceof Variable)) return [];
        return [{ path: prefix + splitCamelCase(key), aliases: [prefix + variable.name], variable }];
    });
}

function readSettlement(prefix, settlement) {
    const { market } = settlement;
    return [
        ...readVariables(prefix, settlement),
        ...settlement.getBuildings().flatMap(building => {
            // By the name the player sees (Wooden Huts after an upgrade). The id (the name, unless there are two of a kind) still works
            const entries = readVariables(`${prefix}buildings/${building.displayName}/`.toLowerCase(), building);
            const idEntries = readVariables(`${prefix}buildings/${building.id}/`.toLowerCase(), building);
            return entries.map((entry, i) => ({ ...entry, aliases: [...entry.aliases, idEntries[i].path, ...idEntries[i].aliases] }));
        }),
        ...settlement.resourceStorages.flatMap(storage => readVariables(`${prefix}resources/${storage.resource.name}/`, storage)
            // As the cards of the buildings call it: "food stock, daily change"
            .map(entry => entry.variable !== storage.amount ? entry
                : { ...entry, aliases: [...entry.aliases, `${prefix}${storage.resource.name} stock, daily change`, `${prefix}${storage.resource.name} stock`] })),
        ...settlement.rationResources.flatMap((resource, i) => readVariables(`${prefix}rations/${resource.name}/`, {
            ideal: settlement.idealRations[i], demanded: settlement.rationsDemanded[i], achieved: settlement.rationsAchieved[i],
        })),
        ...readVariables(`${prefix}market/`, market),
        ...market.marketResources.flatMap(resource => readVariables(`${prefix}market/${resource.resource.name}/`, resource)),
        ...readVariables(`${prefix}leader/`, settlement.leader),
        ...readVariables(`${prefix}faction/`, settlement.leader.faction),
    ];
}

function readBattle(event) {
    const { battle } = event.occurrence;
    if (!battle) return [];
    // The numbers of the log, by their names: "battle/your total attack (round 3)"
    const logVariables = battle.log.flatMap(({ vars }) => Object.values(vars)).map(variable => ({ path: `battle/${variable.name}`, aliases: [], variable }));
    return [
        ...readVariables('battle/', battle),
        ...readVariables('battle/your army/', battle.playerArmy),
        ...readVariables('battle/enemy army/', battle.enemyArmy),
        ...logVariables,
    ];
}

/** The numbers in the text of an event that is going on, such as the bandits of a raid: "bandit raid/bandits" */
function readEventText(event) {
    if (!event.isActive()) return [];
    return Object.entries(event.occurrence.vars || {}).map(([key, variable]) => ({ path: `${event.name}/${splitCamelCase(key)}`, aliases: [], variable }));
}

/** Every Variable with a path, in order. The same Variable can have several paths. */
export function listVariables(game) {
    return [
        { path: 'treasury', aliases: ['gold'], variable: game.treasury },
        { path: 'day', aliases: ['time'], variable: game.gameClock },
        ...game.settlements.flatMap((settlement, i) => readSettlement(i === 0 ? '' : `${settlement.name.toLowerCase()}/`, settlement)),
        ...game.settlements.flatMap(settlement => settlement.settlementEvents.flatMap(readBattle)),
        ...game.settlements.flatMap(settlement => settlement.settlementEvents.flatMap(readEventText)),
    ];
}

/**
 * The paths that a player could reach in the UI, by hovering from what is on screen into one tooltip after the other.
 * For the first settlement only.
 */
export function listVisibleVariables(game) {
    const entries = listVariables(game);
    const visible = new Set();
    const toVisit = getVariablesOnScreen(game);
    while (toVisit.length > 0) {
        const variable = toVisit.pop();
        if (!variable || visible.has(variable)) continue;
        visible.add(variable);
        toVisit.push(...readTooltip(variable).lines.flatMap(line => line.variables));
    }
    return entries.filter(({ variable }) => visible.has(variable));
}

/**
 * Like listVisibleVariables(), and also the Variables in the tooltips that have no path of their own ("Happiness from
 * food" in the tooltip of happiness): their path is that of the tooltip they are in, then their name.
 */
export function listShownVariables(game) {
    const paths = new Map();
    listVariables(game).forEach(({ path, variable }) => { if (!paths.has(variable)) paths.set(variable, path); });
    const found = [];
    const seen = new Set();
    const toVisit = getVariablesOnScreen(game).filter(Boolean).map(variable => ({ variable, path: paths.get(variable) || variable.name }));
    while (toVisit.length > 0) {
        const { variable, path } = toVisit.shift(); // Breadth first, so that the shortest path is kept
        if (seen.has(variable)) continue;
        seen.add(variable);
        found.push({ path, aliases: [], variable });
        readTooltip(variable).lines.flatMap(line => line.variables)
            .forEach(inner => toVisit.push({ variable: inner, path: paths.get(inner) || `${path}/${inner.name}` }));
    }
    return found;
}

/** What is shown without opening any tooltip, see SettlementComponent, BuildingComponent, CharacterComponent and HUD. */
function getVariablesOnScreen(game) {
    const [settlement] = game.settlements;
    const { leader, market } = settlement;
    const isProduced = resource => settlement.resourceBuildings.some(building => building.unlocked && building.outputResource === resource);
    const rations = settlement.rationResources.map((resource, i) => [resource, i]).filter(([resource]) => isProduced(resource));
    return [
        'support', 'happiness', 'health', 'generalProductivity', 'populationSizeExternal', 'populationSizeChange', 'unemployed',
        'homeless', 'localLegitimacy', 'rebellionSupport', 'totalRebellionSupport', 'armyStrength', 'soldiers',
    ].map(key => settlement[key]).concat(
        settlement.totalJobs.variable, settlement.jobsTaken.variable, game.treasury, game.gameClock,
        ...settlement.getBuildings().filter(building => building.unlocked)
            .map(building => [building.size, building.filledJobs, building.totalJobs, building.totalProduction]),
        ...rations.map(([, i]) => [settlement.idealRations[i], settlement.rationsDemanded[i], settlement.rationsAchieved[i]]),
        settlement.resourceStorages.filter(storage => storage.amount.currentValue !== 0 || isProduced(storage.resource)).map(storage => storage.amount),
        ...market.marketResources.filter(({ resource }) => isProduced(resource)).map(resource => Object.values(resource).filter(value => value instanceof Variable)),
        leader.diplomacy, leader.strategy, leader.administration, leader.legitimacy, leader.administrativeEfficiency,
        ...settlement.settlementEvents.flatMap(readBattle).map(entry => entry.variable),
        ...settlement.settlementEvents.flatMap(readEventText).map(entry => entry.variable)
    );
}

/**
 * @param {Game} game
 * @param {string} path
 * @returns {{ path: string, variable: Variable } | null} with the full path
 */
export function findVariable(game, path) {
    const entries = listVariables(game);
    const parts = path.split('/').filter(part => part.trim());
    const firstName = game.settlements[0].name;
    if (parts.length > 1 && simplify(parts[0]) === simplify(firstName)) parts.shift();
    // The start of the path has to be in the list, the rest goes from tooltip to tooltip
    for (let length = parts.length; length > 0; length--) {
        const start = parts.slice(0, length).map(simplify).join('/');
        const matches = otherPath => otherPath.split('/').map(simplify).join('/') === start;
        const entry = entries.find(entry => matches(entry.path)) || entries.find(entry => entry.aliases.some(matches));
        if (entry) return followTooltips(entry, parts.slice(length));
    }
    return null;
}

/** From a Variable on into its tooltip, then into the tooltip of what is there, and so on, by the names shown */
export function followTooltips({ path, variable }, names) {
    if (names.length === 0) return { path, variable };
    const [name, ...otherNames] = names;
    const next = readTooltip(variable).lines.flatMap(line => line.variables).find(other => simplify(other.name) === simplify(name));
    return next ? followTooltips({ path: `${path}/${next.name}`, variable: next }, otherNames) : null;
}

/** Paths that contain all words of the text, to help someone who mistyped one. The shortest come first. */
export function searchPaths(game, text) {
    const words = text.split(/[\s/]+/).map(simplify).filter(word => word);
    return listVariables(game)
        .filter(({ path, aliases }) => words.every(word => [path, ...aliases].some(name => simplify(name).includes(word))))
        .map(({ path }) => path)
        .sort((a, b) => a.length - b.length);
}

/** The path of a Variable, or its name if it has none. Slow, so only for messages. */
export function describeVariable(game, variable) {
    const entry = listVariables(game).find(entry => entry.variable === variable);
    if (entry) return entry.path;
    const ownerName = variable.owner && variable.owner.name ? `${variable.owner.name}: ` : '';
    return ownerName + variable.name;
}
