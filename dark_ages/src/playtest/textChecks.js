/** Checks on what the player reads: the real UI, shown as text (see tooltip.js). */
import { CharacterComponent, FactionResearchComponent } from '../game_logic/characterUI';
import HUD from '../game_logic/hud';
import { SettlementComponent } from '../game_logic/settlement/settlementUI';
import { elementToText, renderComponent } from './tooltip';
import { describeVariable } from './variablePaths';

const BAD_TEXT = /\b(NaN|undefined|null|Infinity)\b|\[object |function ?\(|=>/i; // Also after titleCase()

export function checkText(text, about, report) {
    const badLine = String(text).split('\n').find(line => BAD_TEXT.test(line));
    if (badLine !== undefined) report({ check: 'broken text', severity: 'text', about, actual: `"${badLine.trim()}"`, expected: 'a normal text' });
}

/** The name and tooltip texts of every Variable, also those that are not on screen now. */
export function checkVariableTexts(game, { variables }, report) {
    for (const variable of variables) {
        const badText = [variable.name, ...variable.explanations, ...variable.abridgedExplanations]
            .map(line => line && typeof line === 'object' ? line.text : line)
            .find(text => BAD_TEXT.test(text));
        if (badText !== undefined) checkText(badText, `tooltip of ${describeVariable(game, variable)}`, report);
    }
}

/** Every screen, with the first layer of tooltips. This is the slowest check, so once a day is enough. */
export function checkScreens(game, report) {
    const check = (name, Component, props, state) => {
        try {
            const tooltips = [];
            const text = elementToText(renderComponent(Component, props, state), { onTooltip: content => tooltips.push(elementToText(content)) });
            [text, ...tooltips].forEach(text => checkText(text, name, report));
        } catch (error) {
            report({ check: 'broken screen', severity: 'error', about: name, actual: `an error: ${error.message}`, expected: 'a screen' });
        }
    };
    game.settlements.forEach((settlement, i) => {
        const owner = `settlement ${i + 1}`; // Names can change
        ['production', 'trading', 'military'].forEach((name, tab) => (
            check(`${name} screen of ${owner}`, SettlementComponent, { settlement, game, setSelected: () => {} }, { tab })
        ));
        check(`character screen of ${owner}`, CharacterComponent, { character: settlement.leader, game, setSelected: () => {} });
    });
    check('research screen', FactionResearchComponent, { game, internalTimer: game.gameClock });
    check('top bar', HUD, { game, treasury: game.treasury, gameClock: game.gameClock, harvestEvent: game.harvestEvent });
}

/** What an event says, with its choices and the log of its battle. */
export function checkEventText(event, report) {
    const { battle } = event.occurrence;
    const choices = event.appliedChoice ? [event.appliedChoice] : event.getEventChoices();
    const lines = [...event.getText(), ...choices.flatMap(choice => choice.getText())];
    if (battle) {
        const log = battle.log.map(({ text, vars }) => text.replace(/\{(\w+)\}/g, (_, key) => vars[key] && vars[key].currentValue));
        log.forEach(line => checkText(line, `battle log of ${event.name}`, report));
        if (battle.report) checkText(JSON.stringify(battle.report).replace('"raidSummary":null', ''), `battle report of ${event.name}`, report);
    }
    for (const line of lines) {
        checkText(line, `text of ${event.name}`, report);
        const chance = String(line).match(/(-?[\d.]+)% (?:chance )?of/);
        if (chance && (Number(chance[1]) < 0 || Number(chance[1]) > 100)) {
            report({ check: 'impossible chance', severity: 'text', about: `text of ${event.name}`, actual: `${chance[1]}%`, expected: '0 to 100%', explanation: `It says "${line}".` });
        }
    }
}
