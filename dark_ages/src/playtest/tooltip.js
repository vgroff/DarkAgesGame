/**
 * Shows Variables and UI components as plain text.
 *
 * The text comes from the real components: a component's render() returns a tree of plain objects, which is read here
 * instead of being drawn. So it can't differ from what the UI shows, and follows any change to the tooltips.
 */
import { Cumulator, CumulatorComponent, TrendingVariable, TrendingVariableComponent, VariableComponent } from '../game_logic/UIUtils';
import { EventComponent } from '../game_logic/events/EventComponent'; // Not in events/index.js
import { CustomTooltip, HTMLTooltip } from '../game_logic/utils';
import { Button, Grid } from '@mui/material';

const BLOCK_ELEMENTS = new Set(['div', 'p', 'br', 'option', 'h1', 'h2', 'h3', 'li', Grid]); // Grid: the boxes of the UI

/** Render a component without drawing it. Returns a tree of React elements. */
export function renderComponent(Component, props, state = {}) {
    const instance = new Component({ ...Component.defaultProps, ...props });
    instance.state = { ...instance.state, ...state };
    return instance.childRender ? instance.childRender() : instance.render(); // UIBase.render() waits until it is mounted
}

/**
 * The text of a tree of React elements, as the player sees it without hovering over anything.
 * @param {object} [visitor]
 * @param {function} [visitor.onTooltip] called with the content (React elements) of every tooltip
 * @param {function} [visitor.onVariable] called with the props of every Variable that is shown
 * @param {function} [visitor.onButton] called with the label and props of every button, which is then left out of the text
 * @param {boolean} [visitor.blocksOnOwnLines] start blocks (such as div) on a new line as well, instead of only ending them with one
 */
export function elementToText(node, visitor = {}) {
    if (node === null || node === undefined || typeof node === 'boolean') return '';
    if (typeof node !== 'object') return visitor.isHidden ? '' : String(node);
    if (Array.isArray(node)) return node.map(child => elementToText(child, visitor)).join('');
    const { type, props } = node;
    if (!props) return String(node); // Not an element, so this becomes [object Object]
    if (type === HTMLTooltip) {
        if (visitor.onTooltip) visitor.onTooltip(props.title);
        return elementToText(props.children, visitor);
    }
    if (type === CustomTooltip) return elementToText(CustomTooltip(props), visitor);
    if (type === EventComponent) return ''; // Rendering it has side effects. Use event.getText() instead.
    if (type === Button && visitor.onButton) {
        visitor.onButton(elementToText(props.children), props);
        return '';
    }
    if (type.prototype && type.prototype.isReactComponent) {
        if (type.prototype instanceof VariableComponent || type === VariableComponent) {
            if (visitor.onVariable) visitor.onVariable(props);
        }
        return elementToText(renderComponent(type, props), visitor);
    }
    if (typeof type === 'function') return elementToText(type(props), visitor);
    if (props.open === false) return ''; // A closed popup
    // Text with font size 0 can't be seen (CumulatorComponent with deltaOnly), until a part inside has its own size
    const style = props.style || {};
    const inner = style.fontSize === undefined ? visitor : { ...visitor, isHidden: style.fontSize === 0 };
    // A flex box lays its children side by side with a gap ("Phase: skirmish  Round: 1"), so they need a space between them
    const text = style.display === 'flex'
        ? [props.label, ...[].concat(props.children)].map(child => elementToText(child, inner).trim()).filter(Boolean).join(' ')
        : elementToText(props.label, inner) + elementToText(props.children, inner);
    const isBlock = BLOCK_ELEMENTS.has(type) || style.display === 'block';
    // A margin at the side is a gap as well, e.g. around a separator: "2 killed · 3 injured"
    if (!isBlock) return hasSideMargin(style) && text ? ` ${text} ` : text;
    return (visitor.blocksOnOwnLines ? '\n' : '') + text + '\n';
}

/** Whether a style has a margin left or right. CSS `margin` is "all", "vertical horizontal", or "top right bottom left". */
function hasSideMargin({ margin, marginLeft, marginRight }) {
    const isGap = value => value !== undefined && !/^0(px)?$/.test(String(value).trim());
    const sides = margin === undefined ? [] : String(margin).trim().split(/\s+/);
    const horizontal = sides.length === 1 ? sides : [sides[1], sides[3]];
    return [marginLeft, marginRight, ...horizontal].some(isGap);
}

function getComponent(variable) {
    if (variable instanceof TrendingVariable) return TrendingVariableComponent;
    if (variable instanceof Cumulator) return CumulatorComponent;
    return VariableComponent;
}

/** What the screen shows of a Variable, e.g. "Happiness: 0.17 (→0.167)". `props` are those of its component, e.g. showName. */
export function showVariable(variable, props = {}) {
    return elementToText(renderComponent(getComponent(variable), { variable, showOwner: false, ...props })).trim();
}

/**
 * The name and value of a Variable, and the lines of its tooltip.
 * @returns {{ text: string, lines: { text: string, variables: Variable[] }[] }} `variables` are those that the player
 * can hover over in turn
 */
export function readTooltip(variable) {
    let title = [];
    const element = renderComponent(getComponent(variable), { variable, showOwner: false });
    const text = elementToText(element, { onTooltip: content => { title = content; } }).trim();
    const lines = title.map(line => {
        const variables = [];
        return { text: elementToText(line, { onVariable: props => variables.push(props.variable) }).trim(), variables };
    });
    return { text, lines };
}

/**
 * A Variable as text: its value, and its tooltip below it.
 * @param {Variable} variable
 * @param {object} [options]
 * @param {number} [options.depth] how many layers of tooltips to show. 0 is only the value
 * @param {boolean} [options.raw] add the exact value and base value, which the UI doesn't show
 */
export function inspectVariable(variable, { depth = 1, raw = false } = {}) {
    const output = [];
    const addTooltip = (shownVariable, depthLeft, indent) => {
        if (raw) output.push(`${indent}[value ${shownVariable.currentValue}, base value ${shownVariable.baseValue}]`);
        if (depthLeft <= 0) return;
        const { lines } = readTooltip(shownVariable);
        const isHeader = (line, i) => i === 0 && lines.length > 1 && line.text.toLowerCase() === shownVariable.name.toLowerCase();
        lines.forEach((line, i) => {
            if (isHeader(line, i)) return; // The name, which is already in the line above
            output.push(...line.text.split('\n').map(part => indent + part));
            line.variables.forEach(nested => addTooltip(nested, depthLeft - 1, indent + '    '));
        });
    };
    output.push(readTooltip(variable).text);
    addTooltip(variable, depth, '    ');
    return output.join('\n');
}
