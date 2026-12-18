/**
 * What the player sees on screen, as text. As far as possible the real UI components are read (see playtest/tooltip.js),
 * so that the texts and numbers are exactly those of the game, and follow it when it changes.
 */
import React from 'react';
import { BattleUI } from '../game_logic/events/BattleUI';
import { RaidReport, TributeReport } from '../game_logic/events/RaidReport';
import { LEADER_PRESETS } from '../game_logic/character';
import { CharacterComponent } from '../game_logic/characterUI';
import HUD from '../game_logic/hud';
import { canMake, getBattleMoves, getEventChoices, getMarketGoods, getTradeGoods, hasOverflow, playerActions } from '../game_logic/playerActions';
import { BuildingComponent, ResourceBuilding, Roads } from '../game_logic/settlement/building';
import { MarketResourceComponent } from '../game_logic/settlement/market';
import { MilitaryComponent } from '../game_logic/settlement/militaryUI';
import { RationingComponent } from '../game_logic/settlement/rationing';
import { ResourceStorageComponent } from '../game_logic/settlement/resource';
import { TerrainComponent } from '../game_logic/settlement/terrain';
import { TutorialUI } from '../game_logic/TutorialUI';
import { titleCase } from '../game_logic/utils';
import { updateWarnings } from '../game_logic/warnings';
import { elementToText, showVariable } from '../playtest/tooltip';

/**
 * Reads a component. Buttons are left out of the text, as the command line has its own commands.
 * @returns {{ text: string, tooltips: string[], buttons: { label: string, disabled: boolean }[] }}
 */
export function readScreen(Component, props) {
    return readElement(React.createElement(Component, props));
}

/** The same as readScreen, for elements that are made already */
export function readElement(element) {
    const tooltips = [];
    const buttons = [];
    const text = elementToText(element, {
        onTooltip: content => tooltips.push(elementToText(content).trim()),
        onButton: (label, { disabled }) => buttons.push({ label, disabled: Boolean(disabled) }),
        blocksOnOwnLines: true,
    });
    return { text: tidy(text), tooltips, buttons };
}

/** Removes empty lines and spaces at the ends of lines */
export const tidy = text => text.split('\n').map(line => line.trim()).filter(line => line).join('\n');
/** On one line */
const inLine = (text, separator = ' · ') => tidy(text).split('\n').join(separator);
const indent = (text, spaces = '  ') => text.split('\n').map(line => spaces + line).join('\n');
const getStorage = (settlement, resource) => settlement.resourceStorages.find(storage => storage.resource === resource);

export const getPlayerSettlement = game => game.settlements[0];

// ─── The top of the screen ────────────────────────────────────────────────────

/** The top bar (day, harvest, treasury), why the clock is stopped, and the warnings */
export function showTopBar(game) {
    const { text } = readScreen(HUD, { game, treasury: game.treasury, gameClock: game.gameClock, harvestEvent: game.harvestEvent });
    const lines = [inLine(text, ' · ')];
    const { forceStops } = game.gameClock;
    if (forceStops.length > 0) lines.push(`The clock is stopped: ${forceStops.join('; ')}`);
    // The UI draws the banner all the time, so this doesn't change anything that the session hasn't done already
    updateWarnings(game).forEach(({ text }) => lines.push(`⚠ ${text}`));
    if (game.isGameOver) lines.push('THE GAME IS OVER', ...game.rebellions); // As the game-over pop-up says
    return lines.join('\n');
}

/** Name, leader, terrain, and the stats bar that is shown above every tab */
export function showSettlementHeader(settlement) {
    const terrain = readScreen(TerrainComponent, { terrain: settlement.terrain, prefix: true }).text;
    const stats = [settlement.support, settlement.happiness, settlement.health, settlement.generalProductivity].map(variable => showVariable(variable));
    return `${settlement.name} · ${settlement.leader.name} · ${terrain}\n${stats.join(' | ')}`;
}

// ─── Production tab ───────────────────────────────────────────────────────────

function showPopulation(settlement) {
    const show = variables => variables.map(variable => showVariable(variable)).join(' · ');
    return [
        show([settlement.populationSizeExternal, settlement.populationSizeChange]),
        show([settlement.totalJobs.variable, settlement.jobsTaken.variable, settlement.unemployed, settlement.homeless]),
        show([settlement.localLegitimacy, settlement.rebellionSupport, settlement.totalRebellionSupport]),
        `Auto-assign unemployed: ${settlement.autoManageUnemployed ? 'on' : 'off'}`,
    ].join('\n');
}

function getBuildingProps(game, settlement, building) {
    const can = (action, args = {}) => playerActions[action].can(game, { settlement, building, ...args }).allowed;
    return {
        building,
        isPlayerOwned: settlement.leader.isPlayer,
        buildText: building.getBuildText(settlement.resourceStorages),
        upgradeText: building.getUpgradeText(settlement.resourceStorages),
        downgradeText: building.getDowngradeText(settlement.resourceStorages),
        demolishText: building.getDemolishText(settlement.resourceStorages),
        canBuild: can('build'), canDemolish: can('demolish'), canUpgrade: can('upgrade'), canDowngrade: can('downgrade'),
        canAddWorkers: can('addWorkers'), canRemoveWorkers: can('removeWorkers'),
        addWorkers: building instanceof ResourceBuilding ? () => {} : null,
        outputStorage: building instanceof ResourceBuilding ? getStorage(settlement, building.outputResource) : null,
    };
}

/**
 * One line per building: what its card shows, then its own production and its size, which are in the card's tooltip.
 * The card shows the daily change of the whole stock of its good, the same for all buildings that make it.
 */
function showBuildingLine(game, settlement, building) {
    const { text } = readScreen(BuildingComponent, getBuildingProps(game, settlement, building));
    const card = inLine(text, ' · ').replace(/^\W+/u, ''); // Without the icon
    // Without the Variable's name, which is that of the first kind of building: "Mud Huts production" for Wooden Huts
    const production = building instanceof ResourceBuilding ? [`own production: ${showVariable(building.totalProduction, { showName: false })}`] : [];
    return [card, ...production, showVariable(building.size)].join(' · ');
}

/** The name to type for a building, where it isn't its name: the Mountains have a second coal mine */
const typedName = building => (building.id !== building.name ? ` (type: ${building.id})` : '');

export function showBuildings(game, settlement, { details = false } = {}) {
    return settlement.getBuildings().filter(building => building.unlocked).map(building => {
        if (!details) return showBuildingLine(game, settlement, building);
        const { tooltips } = readScreen(BuildingComponent, getBuildingProps(game, settlement, building));
        const lines = [`${titleCase(building.displayName)}${typedName(building)}`, indent(tidy(tooltips[0] || ''))];
        lines.push(`  Build: ${inLine(building.getBuildText(settlement.resourceStorages).join('\n'), ', ')}`);
        const upgradeText = building.getUpgradeText(settlement.resourceStorages);
        lines.push(`  Upgrade: ${upgradeText.length > 0 ? inLine(upgradeText.join('\n'), ', ') : 'no further upgrade'}`);
        const downgradeText = building.getDowngradeText(settlement.resourceStorages);
        if (downgradeText.length > 0) lines.push(`  Downgrade: ${inLine(downgradeText.join('\n'), ', ')}`);
        const demolishText = building.getDemolishText(settlement.resourceStorages);
        if (demolishText.length > 1) lines.push(`  Demolish: ${inLine(demolishText.join('\n'), ', ')}`); // Only when it loses goods
        return lines.join('\n');
    }).join('\n');
}

function showRations(game, settlement) {
    return settlement.rationResources.map((resource, i) => canMake(settlement, resource) && readScreen(RationingComponent, {
        resource,
        demandedRation: settlement.rationsDemanded[i],
        recievedRation: settlement.rationsAchieved[i],
        idealRation: settlement.idealRations[i],
    }).text).filter(Boolean).map(text => inLine(text)).join('\n');
}

function showStock(settlement) {
    return settlement.resourceStorages
        .filter(storage => storage.amount.currentValue !== 0 || canMake(settlement, storage.resource))
        .map(resourceStorage => inLine(readScreen(ResourceStorageComponent, { resourceStorage }).text, ' '))
        .join('\n');
}

// ─── Other tabs ───────────────────────────────────────────────────────────────

export function showMarket(game, settlement) {
    // As the Trading tab (settlementUI.js): without roads, only what overflows
    const noRoads = settlement.getBuildingByName(Roads.name).size.currentValue === 0;
    const goods = getMarketGoods(settlement).filter(marketResource => !noRoads || hasOverflow(marketResource));
    const rows = goods.map(marketResource => {
        // The rules of the Buy and Sell buttons, as settlementUI.js gives them
        const rule = type => playerActions[type].can(game, { settlement, resource: marketResource.resource, amount: 0.01 });
        const text = readScreen(MarketResourceComponent, {
            marketResource, resourceStorage: getStorage(settlement, marketResource.resource), buyRule: rule('buy'), sellRule: rule('sell'),
        }).text;
        return `${titleCase(marketResource.resource.name)}: ${inLine(text)}`;
    });
    return [...(noRoads ? [`Build Roads to unlock trading.${rows.length > 0 ? ' What doesn\'t fit in the storage is still sold:' : ''}`] : []), ...rows].join('\n');
}

export function showArmy(game, settlement) {
    const { text } = readScreen(MilitaryComponent, { game, settlement });
    return tidy(text);
}

export function showTradeAgreements(game) {
    if (game.tradeAgreements.length === 0) return 'No trade agreements.';
    return game.tradeAgreements.map((agreement, i) => (
        `${i + 1}. You give ${agreement.fromAmount} ${agreement.fromResource.name} for ${agreement.toAmount} ${agreement.toResource.name} each year`
        + `${agreement.active ? `, next delivery: ${game.gameClock.timeTranslator(agreement.getNextExchangeDay()).text}` : ' (ended)'}`
    )).join('\n');
}

/** The settlements of others, and what can be traded with them */
export function showNeighbours(game) {
    return game.settlements.filter(settlement => !settlement.leader.isPlayer).map(settlement => [
        showSettlementHeader(settlement),
        showPopulation(settlement).split('\n').slice(0, 2).join('\n'),
        `They make: ${getTradeGoods(settlement).map(({ name }) => name).join(', ') || 'nothing that can be traded'}`,
        `You make: ${getTradeGoods(getPlayerSettlement(game)).map(({ name }) => name).join(', ') || 'nothing that can be traded'}`,
        `Trade agreements (at most 2, each at most 100 per year):\n${indent(showTradeAgreements(game))}`,
    ].join('\n')).join('\n\n');
}

/** A trait with its tooltip on one line. The first line of the tooltip is only the name. */
const showTrait = trait => `${titleCase(trait.name)}: ${trait.getText().slice(1).map(line => String(line).trim()).join('; ')}`;
const splitCamelCase = text => text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

/** The character screen, with the tooltips of the traits, which the screen only shows on hovering */
export function showCharacter(game) {
    const character = game.playerCharacter;
    const { faction } = character;
    const { text } = readScreen(CharacterComponent, { character, game, setSelected: () => {} });
    const skills = tidy(text).match(/\nSkills\n[\s\S]*?\nFaction\n/); // Skills and attributes, as the screen shows them
    const personal = Object.entries(character.traitGroups).map(([group, { choices, trait }]) => [
        `  ${titleCase(splitCamelCase(group))}:`,
        ...choices.map(Trait => `    ${trait instanceof Trait ? '[x]' : '[ ]'} ${showTrait(new Trait())}`),
    ].join('\n'));
    const privileges = faction.privileges.map(({ name, num, traits }) =>
        `  ${titleCase(name)}: ${num}/${traits.length}${num > 0 ? `, now ${showTrait(traits[num - 1])}` : ''}`);
    return [
        `Name: ${character.name} · Culture: ${titleCase(character.culture.name)} · Religion: ${titleCase(character.religion.name)}`,
        `Cultural traits:\n${(character.culture.lastTraits || []).map(trait => `  ${showTrait(trait)}`).join('\n')}`,
        `Religious traits:\n${(character.religion.lastTraits || []).map(trait => `  ${showTrait(trait)}`).join('\n')}`,
        skills ? skills[0].replace(/\nFaction\n$/, '').trim() : '',
        `Faction: ${faction.name}. Privileges (at most ${faction.numPrivilegesAllowed}; change with: privilege <noble|citizen|clergy> <+1|-1>, then privilege confirm):`,
        ...privileges,
        'Personal traits (choose with: trait <name>, or all five at once with: preset <name>):',
        ...personal,
        `Presets: ${LEADER_PRESETS.map(({ name, description }) => `\n  ${name}: ${description}`).join('')}`,
    ].filter(Boolean).join('\n');
}

export function showResearch(game) {
    const { faction } = game.playerCharacter;
    const lines = [`Pooled research: ${Math.floor(faction.getTotalResearch())}`];
    for (const [category, list] of Object.entries(faction.researchTree)) {
        const done = list.filter(({ researched }) => researched).map(({ name }) => name);
        const next = list.find(({ researched }) => !researched);
        lines.push(`${titleCase(category)}: ${done.length > 0 ? `researched ${done.join(', ')}. ` : ''}`
            + (next ? `Next: ${next.name} (costs ${next.researchCost}): ${next.getEffectList().join('; ')}` : 'all researched'));
    }
    return lines.join('\n');
}

// ─── Events and messages ──────────────────────────────────────────────────────

/** An event with its choices, as in its pop-up. Choices are numbered for the command "choose". */
export function showEvent(game, event) {
    const { battle, tributePaid, raidSummary } = event.occurrence;
    if (battle) {
        // The title and contents of the pop-up, without its frame, which also says "drag · resize from corner"
        const { title, children } = BattleUI({ game, event, onChange: () => {} }).props;
        return `${title}\n${readElement(children).text}\n`
            + (battle.ended ? 'The battle is over. Close the report with: battle close'
                : `Your move (the buttons of the pop-up): ${getBattleMoves(event).map(move => `battle ${move.replace('_', ' ')}`).join(', ')}`);
    }
    const lines = [`Event: ${event.name}${event.read ? '' : ' (new)'}`, ...event.getText().map(line => indent(String(line)))];
    const choices = getEventChoices(event);
    choices.forEach((choice, i) => {
        const { reason } = playerActions.chooseForEvent.can(game, { event, choice: choice.name }); // The pop-up disables the button
        lines.push(`  Choice ${i + 1}: ${[...choice.getText(), ...(reason ? [`Not possible now: ${reason}`] : [])].join('\n      ')}`);
    });
    if (choices.length > 0) lines.push(`  Choose with: choose ${choices.length > 1 ? `<1-${choices.length}>` : '1'}`);
    if (event.appliedChoice) lines.push(`  You chose to: ${event.appliedChoice.getText().join('; ')}`);
    if (tributePaid !== undefined) lines.push(indent(tidy(readScreen(TributeReport, { gold: tributePaid }).text)));
    if (raidSummary) lines.push(indent(tidy(readScreen(RaidReport, { raid: raidSummary }).text)));
    return lines.join('\n');
}

export const getActiveEvents = game => getPlayerSettlement(game).settlementEvents.filter(event => event.isActive() || event.occurrence.battle);

/** Messages that haven't been closed yet, and events that haven't been read */
export function showUnread(game, alreadyShown = []) {
    const lines = game.gameMessages.map(message => `Message: ${message}`);
    getActiveEvents(game).filter(event => !alreadyShown.includes(event))
        .filter(event => !event.read || getEventChoices(event).length > 0 || event.occurrence.battle)
        .forEach(event => lines.push(showEvent(game, event)));
    return lines.join('\n');
}

export function showMessageLog(game, count) {
    // The day as the top bar shows it
    return game.messageLog.slice(-count).map(({ text, day }) => `${game.gameClock.timeTranslator(day).text}: ${text}`).join('\n') || 'No messages yet.';
}

// ─── Everything at once ───────────────────────────────────────────────────────

export function showStatus(game) {
    const settlement = getPlayerSettlement(game);
    const events = getActiveEvents(game);
    const section = (title, text) => `\n${title}\n${indent(text)}`;
    return [
        showTopBar(game),
        showSettlementHeader(settlement),
        showPopulation(settlement),
        section('Buildings (workers/jobs, the daily change of the whole stock of their good, their own production, size):', showBuildings(game, settlement)),
        section('Rations:', showRations(game, settlement) || 'none'),
        section('Stock:', showStock(settlement)),
        section('Market:', showMarket(game, settlement)),
        section('Army:', [settlement.armyStrength, settlement.soldiers].map(variable => showVariable(variable)).join(' · ')),
        section('Trade agreements:', showTradeAgreements(game)),
        section('Events:', events.map(event => `${titleCase(event.name)}${event.read ? '' : ' (new)'}`
            + `${getEventChoices(event).length > 0 ? ', waiting for your choice' : ''}${event.occurrence.battle ? ', battle going on' : ''}`).join('\n') || 'none'),
        game.gameMessages.length > 0 ? `\n${game.gameMessages.length} unread message(s): see them with "messages", close them with "read".` : '',
    ].filter(Boolean).join('\n');
}

/** The tutorial of the game. Hovering over a number is "inspect" here. */
export function showTutorial() {
    return tidy(readScreen(TutorialUI, {}).text);
}
