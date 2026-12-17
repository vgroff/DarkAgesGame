import React from 'react'
import { AbstractModifier } from './modifier';
import { roundNumber, HTMLTooltip, titleCase } from '../utils';
import {Logger} from '../logger'

export const unnamedVariableName = 'unnamed variable';
const maxNotifyRounds = 10; // Normally 1-4 are needed, this only stops feedback loops that are slow (or never) to settle

var textFile;
export function makeTextFile(text){
    var data = new Blob([text], {type: 'text/plain'});

    // If we are replacing a previously generated file we need to
    // manually revoke the object URL to avoid memory leaks.
    if (textFile !== null) {
      window.URL.revokeObjectURL(textFile);
    }

    textFile = window.URL.createObjectURL(data);

    // returns a URL you can use as a href
    return textFile;
};


export class Variable {
    static logText = '';
    static maxStackTrack = 1;
    static logging = false;
    constructor(props) {
        this.name = props.name || unnamedVariableName;
        if (this.name === unnamedVariableName) {
            // console.log('Unnamed variable;')
        }
        this.owner = props.owner || '';
        this.currentValue = this.baseValue;
        this.subscriptions = [];
        this._subscriptionSources = new WeakMap(); // modifier/min/max -> our subscription to it
        this.currentDepth = 0;
        this._changedWhileNotifying = false;
        this.explanations = [];
        this.abridgedExplanations = [];
        this.baseValueExplanations = [];
        this.max = props.max;
        this.min = props.min;
        this.subscribeToMinMax();
        this.printSubs = props.printSubs || false;
        this.displayRound = props.displayRound || 2;
        this.minRelativeChange = props.minRelativeChange ?? 2e-5; // Smaller changes are ignored. 0 for exact bookkeeping

        this.modifiers = [];
        let startingValue = props.startingValue || 0
        this.setNewBaseValue( startingValue, `init base value: ${roundNumber(startingValue, this.displayRound)}`, 0);
        if (props.modifiers) {
            this.setModifiers(props.modifiers);
        }
        this.visualAlerts = props.visualAlerts;
        this.recalculate('init', 0);
    }
    clearSubscriptions() {
        this.subscriptions = [];
    }
    setNewBaseValue(baseValue, explanations, indent=0) {
        if (this.name.includes("stone daily demand")) {
            // debugger;
        }
        if (isNaN(baseValue)) {
            debugger;
            throw Error("nan number");
        }
        if (this.max && baseValue > this.max.currentValue) {
            baseValue = this.max.currentValue;
        } else if (this.min && baseValue < this.min.currentValue) {
            baseValue = this.min.currentValue;
        }
        let recalculate = true;
        if (baseValue === this.baseValue) {
            recalculate = false;
        }
        this.baseValue = baseValue;
        const oldExplanations = this.baseValueExplanations;
        this.baseValueExplanations = explanations;
        if (explanations === undefined) {
            throw Error("Need explanation")
        }
        if (this.baseValueExplanations === null) {
            this.baseValueExplanations = [];
        } else if (!Array.isArray(this.baseValueExplanations)) {
            this.baseValueExplanations = [explanations];
        }
        if (recalculate) {
            this.recalculate(`set new base value - ${explanations}`, indent);
        } else {
            // The same value for another reason. These come first in the explanations
            const replace = old => [...this.baseValueExplanations, ...old.slice(oldExplanations.length)];
            this.explanations = replace(this.explanations);
            this.abridgedExplanations = replace(this.abridgedExplanations);
        }
    }
    removeModifier(removedModifier) {
        if (!(removedModifier instanceof AbstractModifier)) {
            throw Error('not a modifier');
        }
        if (!(this.modifiers.find(modifier => modifier === removedModifier))) {
            throw Error("don't have this");
        }
        let modifiers = this.modifiers.filter(modifier => modifier !== removedModifier);
        this.setModifiers(modifiers)       
    }
    addModifiers(modifiers) {
        for (const modifier of modifiers) {
            this.addModifier(modifier)
        }
    }
    addModifier(modifier) {
        if (!(modifier instanceof AbstractModifier)) {
            throw Error('not a modifier');
        }
        let modifiers = this.modifiers.map(modifier => modifier);
        modifiers.push(modifier);
        this.setModifiers(modifiers)
    }
    setModifiers(modifiers, indent=0) {
        if (modifiers.length === 0 && this.modifiers.length === 0) {
            return;
        }
        
        // Modifiers that stay keep their subscription, and so their place in the notification order
        for (const modifier of this.modifiers) {
            if (!modifiers.includes(modifier)) {
                this._removeSubscriptionSource(modifier);
            }
        }
        this.modifiers = [...modifiers]; // Copy, as recalculate() sorts this array in place
        this.subscribeToModifiers();
        this.recalculate('new modifiers', indent);
    }
    subscribeToModifiers() {
        for (const modifier of this.modifiers) {
            if (this._subscriptionSources.has(modifier)) {
                continue; // Already subscribed
            }
            this._addSubscriptionSource(modifier, modifier.subscribe((indent) => {
                try {
                    this.recalculate(`modifier ${modifier.name} changed`, indent);
                } catch(error) {
                    // Stay subscribed, the next change may well work again
                    console.error('Error in modifier subscription:', error);
                }
            }, 10));
        }
    }
    subscribeToMinMax() {
        if (this.max) {
            this._addSubscriptionSource(this.max,
                this.max.subscribe((indent) => this.recalculate('max changed', indent), 1, 'using as a max')
            );
        }
        if (this.min) {
            this._addSubscriptionSource(this.min,
                this.min.subscribe((indent) => this.recalculate('min changed', indent), 1, 'using as a min')
            );
        }
    }
    subscribe(callback, priority = 0, reason = '') {
        let obj = {callback, priority};
        // Make a new array instead of changing this one, callSubscribers() may be looping over it
        this.subscriptions = [...this.subscriptions, obj].sort((a,b) => b.priority - a.priority);
        if (this.printSubs) {
            console.log("sub to "  + this.name + ' ' + this.currentValue + ' ' + this.subscriptions.length + ' ' + reason)
        }
        return obj;
    }
    unsubscribe(callbackOrSub) {
        // Skip if no subscriptions exist
        if (!this.subscriptions || !this.subscriptions.length) {
            return;
        }

        const previousLen = this.subscriptions.length;
        this.subscriptions = this.subscriptions.filter(c => c !== callbackOrSub && c.callback !== callbackOrSub);
        
        if (previousLen !== this.subscriptions.length && this.printSubs) {
            console.log("unsubs from "  + this.name + ' ' + this.currentValue + ' ' + this.subscriptions.length);
        }
    }
    callSubscribers(indent) {
        // Subscribers may subscribe/unsubscribe others while we loop. That replaces this.subscriptions, so
        // this still loops over the original list: new subscribers wait for the next change.
        for (const subscription of this.subscriptions) {
            if (!this.subscriptions.includes(subscription)) {
                continue; // An earlier subscriber just removed it
            }
            if (subscription.callback(indent) === false) {
                this.unsubscribe(subscription);
            }
        }
    }
    // A subscriber can make this variable change again while we are still notifying. To avoid endless recursion
    // the depth guard in _updateValue() doesn't pass that second change on, which would leave subscribers that
    // already ran with the old value. So notify again until nothing changes.
    _notifyUntilSettled(indent) {
        let rounds = 0;
        do {
            this._changedWhileNotifying = false;
            this.callSubscribers(indent);
            rounds += 1;
        } while (this._changedWhileNotifying && rounds < maxNotifyRounds);
    }
    recalculate(reason='', indent=0, quietly=false) {
        if (quietly) {
            this._updateValue(reason, indent, quietly);
            return;
        }
        this.currentDepth += 1;
        try {
            this._updateValue(reason, indent, quietly);
        } finally {
            // Must also happen if something threw, otherwise the next change wouldn't notify anyone
            this.currentDepth -= 1;
        }
    }
    _updateValue(reason, indent, quietly) {
        this.modifiers.sort((a, b) => {
            return a.priority() - b.priority();
        });
        let value = this.baseValue;
        let explanations = this.baseValueExplanations.map(val => val); // Need to copy the array
        let abridgedExplanations = this.baseValueExplanations.map(val => val); // Need to copy the array
        for (let modifier of this.modifiers) {
            let result = modifier.modify(value, indent, this.displayRound);
            if (value !== result.result) {
                abridgedExplanations.push({text: result.text, variable: result.variable, type:modifier.type, textPriority: result.textPriority});
            }
            explanations.push({text: result.text, variable: result.variable, type:modifier.type, textPriority: result.textPriority});
            value = result.result;
            if (isNaN(result.result)) {
                throw Error("nan number");
            }
        }
        if (this.max && value > this.max.currentValue) {
            const isRounding = value - this.max.currentValue < 1e-8;
            value = this.max.currentValue;
            if (!isRounding) explanations.push({text: `max value is ${this.max.currentValue}`})
            if (!isRounding) abridgedExplanations.push({text: `max value is ${this.max.currentValue}`})
        } else if (this.min && value < this.min.currentValue) {
            const isRounding = this.min.currentValue - value < 1e-8;
            value = this.min.currentValue;
            if (!isRounding) explanations.push({text: `min value is ${this.min.currentValue}`})
            if (!isRounding) abridgedExplanations.push({text: `min value is ${this.min.currentValue}`})
        }
        let eps = 1e-8;
        let absChange = Math.abs(this.currentValue - value);
        if (this.currentValue === undefined || (Math.abs(absChange) > eps && (Math.abs(this.currentValue) < eps || absChange / Math.abs(this.currentValue) > this.minRelativeChange))) {
            if (Variable.logging) {
                Variable.logText += '  '.repeat(indent);
                Variable.logText += `recalculated ${this.name} to ${roundNumber(value, 7)} ${ Math.abs(this.currentValue - value)} - ${reason}`;
            }
            this.currentValue = value;
            this.explanations = explanations;
            this.abridgedExplanations = abridgedExplanations;
            if (this.currentDepth < 2 && !quietly) {
                if (Variable.logging) {
                    Variable.logText += `- calling subscribers\n`;
                }
                this._notifyUntilSettled(indent + 1);
            } else {
                this._changedWhileNotifying = !quietly;
                if (Variable.logging) {
                    Variable.logText += `- end recursion here\n`;
                }
            }
            if (isNaN(this.currentValue)) {
                debugger;
                throw Error("nan number");
            }
        } else {
            this.explanations = explanations;
            this.abridgedExplanations = abridgedExplanations;
        }
    }
    init() {
        // Track initialization state to ensure proper order
        if (this._initializing) {
            return; // Prevent recursive initialization
        }
        this._initializing = true;
        
        try {
            // Clear any stale subscriptions first
            this.clearSubscriptions();
            
            // Initialize min/max first if they exist
            if (this.min && this.min.init) {
                this.min.init();
            }
            if (this.max && this.max.init) {
                this.max.init();
            }
            
            // Drop our old subscriptions, they are made again below
            for (const source of [...(this.modifiers || []), this.min, this.max]) {
                this._removeSubscriptionSource(source);
            }
            this._subscriptionSources = new WeakMap(); // Missing on some loaded objects
            
            // Initialize modifiers first
            if (this.modifiers) {
                // Sort modifiers by priority
                this.modifiers.sort((a, b) => {
                    if (!a || !b) return 0;
                    return (a.priority?.() || 0) - (b.priority?.() || 0);
                });
                
                // Initialize each modifier
                for (const modifier of this.modifiers) {
                    if (modifier && modifier.init) {
                        modifier.init();
                    }
                }
            }
            
            // Now restore subscriptions in correct order
            if (this.modifiers) {
                this.subscribeToModifiers();
            }
            
            // Restore min/max subscriptions
            this.subscribeToMinMax();
            
            // Restore saved subscription priorities
            if (this._savedSubscriptionPriorities) {
                for (const subInfo of this._savedSubscriptionPriorities) {
                    this.subscribe(() => {}, subInfo.priority, subInfo.reason);
                }
                delete this._savedSubscriptionPriorities;
            }
            
            // Recalculate after all subscriptions are restored
            this.recalculate('init after load', 0);
        } catch (error) {
            console.error('Error during Variable initialization:', error);
        } finally {
            this._initializing = false;
        }
    }

    _addSubscriptionSource(source, subscription) {
        if (!source || !subscription) {
            return;
        }

        if (!this._subscriptionSources) {
            this._subscriptionSources = new WeakMap();
        }
        this._subscriptionSources.set(source, subscription);
    }

    _removeSubscriptionSource(source) {
        if (!this._subscriptionSources || !source) {
            return;
        }
        
        if (!this._subscriptionSources.has(source)) {
            return;
        }

        const subscription = this._subscriptionSources.get(source);
        if (subscription) {
            source.unsubscribe(subscription);
        }
        this._subscriptionSources.delete(source);
    }
}

export class VariableComponent extends React.Component {
    constructor(props) {
        if (props.variable === undefined) {
            throw Error('need a variable to show')
        }
        super(props);
        this.printSubs = props.printSubs || false;
        this.subscribed = false;
        this.ingestProps(props, false);
        if (this.variable) {
            this.state = {variable: this.variable};
        } else {
            this.state = {variable: 'nan'};
        }
        // console.log('new var created ' + this.variable.name + ' subbed: ' + this.variable.subscriptions);
    }
    ingestProps(props, forceSubscribe=false) {
        let wasSubscribed = this.subscribed;
        if (wasSubscribed) {
            this.variable.unsubscribe(this.callback);
            this.subscribed = false
            if (this.printSubs) {
                console.log(`${this.name} component unsubscribed from ${this.variable.name}`)
            }
        }
        this.variable = props.variable;
        if (wasSubscribed || forceSubscribe) {
            this.trySubscribe();
        }
        // console.log('new props on var ' + this.variable.name);
    }
    componentDidUpdate(prevProps) {
        if (prevProps.variable !== this.props.variable) {
            if (!this.props.variable) {
                throw Error('no variable');
            }
            this.ingestProps(this.props);
        }
    }
    componentDidMount() {
        this.trySubscribe();
    }
    componentWillUnmount() {
        if (this.subscribed) {
            this.variable.unsubscribe(this.callback);
            this.subscribed = false            
        }
    }
    trySubscribe() {
        if (!this.subscribed) {
            let self = this;
            if (this.variable) {
                this.callback = this.variable.subscribe(() => {
                    self.setState({variable:self.variable})
                }, 0, 'display');
                this.subscribed = true;
                if (this.printSubs) {
                    console.log(`Component subscribed to ${this.variable.name}`)
                }
            }
        }
    }
    render (extraChildren, extraStyle, miscProps={}) {
        let alerts = this.variable.visualAlerts ? this.variable.visualAlerts(this.variable) : null;
        let extraExtraStyle = alerts ? {color: "red"} : {};
        let ownerText = (this.variable.owner && this.props.showOwner && this.variable.owner.name !== unnamedVariableName) ? `${this.variable.owner.name}'s ` : '';
        let nameText = (this.props.showName && this.variable.name !== unnamedVariableName) ? <span>{ownerText ? this.variable.name : titleCase(this.variable.name)}: </span> : '';
        let displayValue = roundNumber(this.props.showBase ? this.variable.baseValue : this.variable.currentValue, this.variable.displayRound);
        let maxText = (this.props.showMax && this.variable.max) ? `/${roundNumber(this.variable.max.currentValue, this.variable.displayRound)}` : null;
        // Pill style for nested VariableComponent values inside tooltips.
        // The outer span uses position:relative + overflow:visible so the inner
        // MUI Tooltip (which uses disablePortal and renders inline) does NOT push
        // surrounding content down when it appears — it floats absolutely over the top.
        const innerPillWrapStyle = {
            display: 'inline-block',
            position: 'relative',
            verticalAlign: 'baseline',
        };
        const innerPillStyle = {
            display: 'inline-block',
            padding: '0px 5px',
            borderRadius: '3px',
            border: '1px solid #c8c8d0',
            backgroundColor: '#f7f7f9',
            fontFamily: 'monospace',
            fontSize: '12px',
            color: '#333',
            cursor: 'pointer',
        };
        function mapExplanationToHTML(explanation, i) {
            if (explanation.variable && explanation.textPriority) {
                // Complex modifier types (scaledAddition, scaledMultiplication, invLogit):
                // show the full descriptive text AND a hoverable pill for the variable.
                return (
                    <span style={{ textAlign: 'right', display: 'block', color: '#444' }} key={i}
                        onClick={() => { Logger.setInspect(explanation.variable); }}>
                        {titleCase(explanation.text)}{' '}
                        <span style={innerPillWrapStyle}>
                            <span style={innerPillStyle}>
                                <VariableComponent variable={explanation.variable} showName={true} showOwner={false} />
                            </span>
                        </span>
                        <br />
                    </span>
                );
            } else if (explanation.variable) {
                // Simple modifier types (addition, subtraction, multiplication, etc.):
                // show "{type} with [pill]" — the pill already shows name + value.
                return (
                    <span style={{ textAlign: 'right', display: 'block', color: '#444' }} key={i}
                        onClick={() => { Logger.setInspect(explanation.variable); }}>
                        {titleCase(explanation.type)} with{' '}
                        <span style={innerPillWrapStyle}>
                            <span style={innerPillStyle}>
                                <VariableComponent variable={explanation.variable} showName={true} showOwner={false} />
                            </span>
                        </span>
                        <br />
                    </span>
                );
            } else if (explanation.text) {
                return (
                    <span style={{ textAlign: 'right', display: 'block', color: '#555' }} key={i}>
                        {titleCase(explanation.text)}<br />
                    </span>
                );
            } else if (typeof(explanation) === 'string') {
                return (
                    <span style={{ textAlign: 'right', display: 'block', color: '#555' }} key={i}>
                        {titleCase(explanation)}<br />
                    </span>
                );
            } else if (explanation === null) {
                return null;
            } else {
                throw Error('what');
            }
        }
        let explanations = this.variable.explanations.map((explanation, i) => mapExplanationToHTML(explanation, i));
        let abridgedExplanations = this.variable.abridgedExplanations.map((explanation, i) => mapExplanationToHTML(explanation, i));
        explanations = explanations.concat(alerts ? alerts.map(alert => {
            return <span style={{textAlign: "right", ...extraExtraStyle}} key={alert} >{titleCase(alert)}<br /></span>;
        }) : []);
        abridgedExplanations = abridgedExplanations.concat(alerts ? alerts.map(alert => {
            return <span style={{textAlign: "right", ...extraExtraStyle}} key={alert} >{titleCase(alert)}<br /></span>;
        }) : []);
        let preText = miscProps.preText || null;
        // If a description prop is provided, prepend it to the tooltip so callers don't need
        // a separate outer CustomTooltip wrapper (which would create two overlapping tooltips).
        if (this.props.description) {
            const descSpan = <span style={{textAlign: "right", display: 'block', fontStyle: "italic", color: '#666'}} key="desc">{this.props.description}<br /></span>;
            abridgedExplanations = [descSpan, ...abridgedExplanations];
        }
        // Prepend a bold variable name header to the tooltip, matching the tutorial demo style.
        const varName = this.variable.name !== unnamedVariableName ? this.variable.name : null;
        if (varName && abridgedExplanations.length > 0) {
            const headerSpan = (
                <span key="header" style={{
                    display: 'block', textAlign: 'left', fontWeight: 'bold',
                    color: '#444', marginBottom: '3px',
                    borderBottom: '1px solid #e0e0e8', paddingBottom: '3px',
                }}>
                    {titleCase(varName)}
                </span>
            );
            abridgedExplanations = [headerSpan, ...abridgedExplanations];
        }
        // Append a "= finalValue" footer line at the bottom of the tooltip, matching the
        // tutorial demo style. Only shown when there are modifier explanations (i.e. the
        // value is not just the base value with no modifiers applied).
        // Modifier entries are objects with a `type` field; base value entries are plain strings.
        const hasModifierExplanations = this.variable.abridgedExplanations.some(e => e && typeof e === 'object' && e.type);
        if (hasModifierExplanations && abridgedExplanations.length > 0) {
            const footerSpan = (
                <span key="footer" style={{
                    display: 'block', textAlign: 'right', fontWeight: 'bold',
                    color: '#333', marginTop: '4px',
                    borderTop: '1px solid #e0e0e8', paddingTop: '4px',
                }}>
                    = {displayValue}
                </span>
            );
            abridgedExplanations = [...abridgedExplanations, footerSpan];
        }
        if (!this.props.expanded) {
            return <HTMLTooltip title={abridgedExplanations} style={{textAlign: "right"}} pinOnClick={true}>
                <span style={{"textAlign": "center", ...this.props.style, ...extraStyle, ...extraExtraStyle}}>
                    <span key={0} onClick={() => {Logger.setInspect(this.variable.owner)}}>{ownerText}</span>
                    <span key={1} onClick={() => {Logger.setInspect(this.variable)}}>{nameText}{preText}{displayValue}{maxText}{this.props.children}{extraChildren}</span>
                </span>
                </HTMLTooltip>
        } else {
            return <div>
                <div style={{"textAlign": "right", ...this.props.style, ...extraStyle}}>
                    <span key={0} onClick={() => {Logger.setInspect(this.variable.owner)}}>{ownerText}</span>
                    <span key={1} onClick={() => {Logger.setInspect(this.variable)}}>{nameText}{preText}{displayValue}{maxText}{this.props.children}{extraChildren}</span>
                </div>
                <div style={{"textAlign": "center", "fontWeight": "bold", ...this.props.style}}>
                    <span style={{}}>Explanation:</span> <br/>
                </div>
                <div style={{"textAlign": "right", ...this.props.style}}>
                    {explanations}
                </div>
                < br/>
                <div style={{"textAlign": "left", ...this.props.style}} onClick={() => {Logger.setInspect({logVar:this.variable})}}>
                    {nameText} Object access
                </div>
            </div>
        }
    }
}

Variable.defaultProps = {
    modifiers: []
};

VariableComponent.defaultProps = {
    showName: true,
    showOwner: true,
    showBase: false,
    showMax: false,
    expanded: false
};
