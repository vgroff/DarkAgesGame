import React from 'react';
import { Button, FormControl, Grid, InputLabel, MenuItem, Select, TextField } from '@mui/material';
import { Cultures, LEADER_PRESETS, getAllowedReligions } from './character';
import { playerActions } from './playerActions';
import { ResearchComponent } from './settlement/research';
import { ThemeContext } from './theme';
import UIBase from './UIBase';
import { VariableComponent } from './UIUtils';
import { CustomTooltip, HTMLTooltip, titleCase } from './utils';

export class ChoiceComponent extends React.Component {
    constructor(props) {
        super(props);
        this.state = {edit: false};
    }
    render() {
        this.chosen = this.props.chosen;
        this.groupName = this.props.groupName;
        this.choices = this.props.choices;
        this.editable = this.props.editable !== undefined ? this.props.editable : false; // If not, lockedReason can say why
        this.edit = this.state.edit && this.editable;
        if (!this.chosen && this.choices) {
            this.edit = true;
        }
        const extensive = this.props.extensive || false;
        let tooltipElement;
        if (extensive && this.chosen && typeof this.chosen.getTraits === 'function') {
            const traits = this.chosen.lastTraits || this.chosen.getTraits();
            const tooltipTitle = (
                <div>
                    <span style={{ fontStyle: 'italic', display: 'block', marginBottom: '4px' }}>
                        {`${titleCase(this.chosen.name)} has the following traits:`}
                    </span>
                    {traits && traits.map((trait, i) => (
                        <CustomTooltip key={i} items={trait.getText()} style={{ textAlign: 'left' }}>
                            <span style={{ display: 'block', cursor: 'default', padding: '1px 0', textDecoration: 'underline dotted' }}>
                                {titleCase(trait.name)}
                            </span>
                        </CustomTooltip>
                    ))}
                    {this.props.lockedReason && <span style={{ fontStyle: 'italic', display: 'block', marginTop: '4px' }}>{this.props.lockedReason}</span>}
                </div>
            );
            tooltipElement = (chosen, label) => (
                <HTMLTooltip title={tooltipTitle} style={{ textAlign: 'center', alignItems: 'center', justifyContent: 'center' }}>
                    <span>{label}</span>
                </HTMLTooltip>
            );
        } else {
            tooltipElement = (chosen, label) => (
                <CustomTooltip items={[...(chosen.getText ? chosen.getText() : []), ...(this.props.lockedReason ? [this.props.lockedReason] : [])]} style={{ textAlign: 'center', alignItems: 'center', justifyContent: 'center' }}>
                    <span>{label}</span>
                </CustomTooltip>
            );
        }
        return <div>
            {!this.edit && this.chosen ?
            <div onClick = {() => !this.edit && this.choices ? this.setState({edit: !this.edit}) : null}>
                {tooltipElement(this.chosen, `${this.groupName ? `${titleCase(this.groupName)}: ` : ''}${titleCase(this.chosen.name)}`)}
            </div> :
            <FormControl fullWidth size={"small"}>
                <InputLabel id="demo-simple-select-label">{this.groupName}</InputLabel>
                <Select
                    labelId="demo-simple-select-label"
                    id="demo-simple-select"
                    value={this.chosen || ''}
                    label={this.groupName}
                    onChange={(e) => {this.props.handleChange(e.target.value, this.chosen); this.setState({edit: false});}}
                >
                    {this.choices.map((choice,i) => {
                        return <MenuItem key={choice.name+i} value={choice}><ChoiceComponent chosen={choice} edit={false} extensive={extensive}/></MenuItem>
                    })}
                </Select>
            </FormControl>}
        </div>
    }
}

export class FactionComponent extends UIBase {
    constructor(props) {
        super(props);
        this.addVariableGetters([{ key: 'legitimacy', get: ({ faction }) => faction.leader.legitimacy }]);
    }
    can(action, args) {
        return playerActions[action].can(this.props.game, { faction: this.faction, ...args }).allowed;
    }
    do(action, args) {
        playerActions[action].do(this.props.game, { faction: this.faction, ...args });
        this.forceUpdate();
    }
    childRender() {
        this.faction = this.props.faction;
        let privileges = this.faction.privileges;
        return <div>
            <div onClick = {() => this.faction.leader.isPlayer ? this.setState({editName: true}) : null}>
                {this.state.editName && this.faction.leader.isPlayer ? 
                    <TextField id="outlined-basic" label="Name" variant="outlined" defaultValue={this.faction.name} 
                        onChange={(e) => this.do('renameFaction', { name: e.target.value })} onKeyUp={(event) => event.key==="Enter" ? this.setState({editName: false}) : null}/>
                    : <CustomTooltip items={this.faction.getText()} style={{textAlign:'center', alignItems: "center", justifyContent: "center"}}>
                        <span>Faction: {titleCase(this.faction.name)}<br /><br /></span>
                    </CustomTooltip>}
            </div>
            {privileges.map(privilege => {
                return <span key={`privilege_${privilege.name}`}>{titleCase(privilege.name)}: {privilege.num ? 
                    <CustomTooltip items={privilege.traits[privilege.num - 1].getText()} style={{textAlign:'center', alignItems: "center", justifyContent: "center"}}>
                        <span>{titleCase(privilege.traits[privilege.num - 1].name)} ({privilege.num}/{privilege.traits.length})</span>
                    </CustomTooltip>
                    : <span>None ({privilege.num}/{privilege.traits.length})</span>} 
                <Button variant="outlined" disabled={!this.can('changePrivilege', { privilege, change: 1 })} onClick={() => this.do('changePrivilege', { privilege, change: 1 })} sx={{minHeight: "100%", maxHeight: "100%", minWidth: "6px", maxWidth: "6px"}}>+</Button>
                <Button variant="outlined" disabled={!this.can('changePrivilege', { privilege, change: -1 })} onClick={() => this.do('changePrivilege', { privilege, change: -1 })} sx={{minHeight: "100%", maxHeight: "100%", minWidth: "6px", maxWidth: "6px"}}>-</Button>    
                <br /> </span>
            })}
            <Button variant="outlined" disabled={!this.can('confirmPrivileges')} onClick={() => this.do('confirmPrivileges')}>
                Confirm Privilege Changes
            </Button>
        </div>
    }
}

/**
 * Renders the faction's shared research tree.
 * Shows pooled research total, and all research categories with sequential unlock.
 * Subscribes to internalTimer so it re-renders each tick (research points update).
 * Intended to be rendered in a top-level Research panel (not inside SettlementComponent).
 */
export class FactionResearchComponent extends UIBase {
    constructor(props) {
        super(props);
        this.addVariables([props.internalTimer]);
    }
    childRender() {
        const { game } = this.props;
        const { faction } = game.playerCharacter;
        const totalResearch = faction.getTotalResearch();
        return <div>
            <div style={{ marginBottom: '8px', color: '#555', fontSize: '13px' }}>
                Pooled research: <b>{Math.floor(totalResearch)}</b>
            </div>
            <Grid container spacing={2} justifyContent="center" alignItems="flex-start">
                {Object.entries(faction.researchTree).map(([category, researchList], i) =>
                    <Grid item xs={6} key={category}>
                        <div style={{ fontWeight: 'bold', color: '#555', marginBottom: '4px' }}>{titleCase(category)}</div>
                        {researchList.map((research, j) => {
                            const visible = research.researched || j === 0 || researchList[j - 1].researched;
                            return visible ? <ResearchComponent
                                key={j}
                                research={research}
                                settlements={faction.settlements}
                                canResearch={playerActions.research.can(game, { research }).allowed}
                                visible={visible}
                                activateResearch={() => { playerActions.research.do(game, { research }); this.forceUpdate(); }}
                            /> : null;
                        })}
                    </Grid>
                )}
            </Grid>
        </div>;
    }
}

export class CharacterComponent extends UIBase {
    constructor(props) {
        super(props);
        // Use dynamic getters so subscriptions re-wire when props.character changes
        this.addVariableGetters([
            { key: 'legitimacy', get: (p) => p.character.legitimacy }
        ]);
    }
    do(action, args) {
        playerActions[action].do(this.props.game, { character: this.character, ...args });
        this.forceUpdate(); // E.g. the allowed religions depend on the culture
    }
    childRender() {
        this.character = this.props.character;
        // Whether the player may change these now, and if not why (only on the first day)
        const ask = (action, args) => playerActions[action].can(this.props.game, { character: this.character, ...args });
        const cultureRule = ask('chooseCulture', { culture: this.character.culture });
        const religionRule = ask('chooseReligion', { religion: this.character.religion });
        const presetRule = preset => ask('choosePreset', { preset });
        const traitRule = ({ trait, choices }) => ask('chooseTrait', { trait: trait || new choices[0]() });
        const theme = this.context;
        const c = theme ? theme.colors : null;

        // ── Shared style helpers ──────────────────────────────────────────────
        const sectionDivider = <div style={{
            borderTop: `1px solid ${c ? c.borderLight : '#e0e0e0'}`,
            margin: '10px 0 6px',
        }} />;

        const sectionLabel = (text) => <div style={{
            fontSize: '10px',
            fontWeight: 'bold',
            textTransform: 'uppercase',
            letterSpacing: '0.07em',
            color: c ? c.textMuted : '#aaa',
            marginBottom: '4px',
            marginTop: '2px',
        }}>{text}</div>;

        const presetBoxStyle = c ? {
            marginBottom: '10px',
            padding: '8px 10px',
            border: `1px solid ${c.borderMid}`,
            borderRadius: '4px',
            backgroundColor: c.contentBgAlt,
        } : {
            marginBottom: '8px', padding: '6px',
            border: '1px solid #ccc', borderRadius: '4px', background: '#f9f9f9',
        };

        const presetLabelStyle = c ? {
            fontSize: '12px',
            fontWeight: 'bold',
            color: c.textMuted,
            marginBottom: '6px',
            display: 'block',
        } : { fontSize: '12px', fontWeight: 'bold' };

        const presetBtnSx = c ? {
            mr: 0.5, mb: 0.5,
            fontSize: '12px',
            padding: '3px 8px',
            textTransform: 'none',
            borderColor: c.btnBorder,
            color: c.btnText,
            '&:hover': { borderColor: c.accentHover, backgroundColor: c.contentBgHover },
        } : { mr: 0.5, mb: 0.5, fontSize: '11px', padding: '2px 6px', textTransform: 'none' };

        const statRowStyle = { marginBottom: '3px' };

        return <div style={{ padding: '4px 2px' }}>

            {/* ── Identity ─────────────────────────────────────────────────── */}
            {sectionLabel('Identity')}
            <div style={{ marginBottom: '4px' }}>
                <span style={{ fontSize: '13px', color: c ? c.textMuted : '#888', marginRight: '6px' }}>Name:</span>
                <span onClick={() => this.character.isPlayer ? this.setState({editName: true}) : null}
                      style={{ cursor: this.character.isPlayer ? 'pointer' : 'default' }}>
                    {this.state.editName && this.character.isPlayer
                        ? <TextField id="outlined-basic" label="Name" variant="outlined" size="small"
                            defaultValue={this.character.name}
                            onChange={(e) => this.do('renameCharacter', { name: e.target.value })}
                            onKeyUp={(event) => event.key === "Enter" ? this.setState({editName: false}) : null} />
                        : <span style={{ fontWeight: 'bold' }}>{this.character.name}</span>
                    }
                </span>
            </div>
            <div style={{ ...statRowStyle, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '13px', color: c ? c.textMuted : '#888', minWidth: '52px' }}>Culture:</span>
                <ChoiceComponent key="culture" editable={cultureRule.allowed} lockedReason={this.character.isPlayer ? cultureRule.reason : null}
                    chosen={this.character.culture}
                    choices={Object.values(Cultures).map(choice => new choice())}
                    groupName={null}
                    extensive={true}
                    handleChange={culture => this.do('chooseCulture', { culture })} />
            </div>
            <div style={{ ...statRowStyle, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '13px', color: c ? c.textMuted : '#888', minWidth: '52px' }}>Religion:</span>
                <ChoiceComponent key={`religion_${this.character.culture?.name}`} editable={religionRule.allowed} lockedReason={this.character.isPlayer ? religionRule.reason : null}
                    chosen={this.character.religion}
                    choices={getAllowedReligions(this.character.culture).map(R => new R())}
                    groupName={null}
                    extensive={true}
                    handleChange={religion => this.do('chooseReligion', { religion })} />
            </div>

            {/* ── Cultural & Religious Traits ───────────────────────────────── */}
            {sectionDivider}
            {sectionLabel('Cultural Traits')}
            {this.character.culture.lastTraits && this.character.culture.lastTraits.length > 0
                ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '4px' }}>
                    {this.character.culture.lastTraits.map((trait, i) =>
                        <CustomTooltip key={`cultural_trait_${trait.name}_${i}`} items={trait.getText()} style={{ textAlign: 'center' }}>
                            <span style={{ fontSize: '12px', padding: '2px 6px', cursor: 'default',
                                           border: `1px solid ${c ? c.borderLight : '#ddd'}`,
                                           borderRadius: '3px', backgroundColor: c ? c.contentBgAlt : '#f5f5f5' }}>
                                {titleCase(trait.name)}
                            </span>
                        </CustomTooltip>
                    )}
                  </div>
                : <span style={{ fontSize: '12px', color: c ? c.textMuted : '#aaa' }}>None</span>
            }
            {sectionLabel('Religious Traits')}
            {this.character.religion?.lastTraits && this.character.religion.lastTraits.length > 0
                ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '4px' }}>
                    {this.character.religion.lastTraits.map((trait, i) =>
                        <CustomTooltip key={`religious_trait_${trait.name}_${i}`} items={trait.getText()} style={{ textAlign: 'center' }}>
                            <span style={{ fontSize: '12px', padding: '2px 6px', cursor: 'default',
                                           border: `1px solid ${c ? c.borderLight : '#ddd'}`,
                                           borderRadius: '3px', backgroundColor: c ? c.contentBgAlt : '#f5f5f5' }}>
                                {titleCase(trait.name)}
                            </span>
                        </CustomTooltip>
                    )}
                  </div>
                : <span style={{ fontSize: '12px', color: c ? c.textMuted : '#aaa' }}>None</span>
            }

            {/* ── Personal Traits ───────────────────────────────────────────── */}
            {sectionDivider}
            {sectionLabel('Personal Traits')}
            {/* Quick presets — only shown for player character */}
            {this.character.isPlayer && <div style={presetBoxStyle}>
                <span style={presetLabelStyle}>Quick Presets:</span>
                {LEADER_PRESETS.map(preset =>
                    <CustomTooltip key={preset.name} items={[preset.description, presetRule(preset).reason].filter(Boolean)} style={{textAlign: 'center'}}>
                        <span><Button variant="outlined" size="small" disabled={!presetRule(preset).allowed} onClick={() => this.do('choosePreset', { preset })} sx={presetBtnSx}>
                            {preset.name}
                        </Button></span>
                    </CustomTooltip>
                )}
            </div>}
            {Object.entries(this.character.traitGroups).map(([key, traitGroup], i) =>
                (this.character.isPlayer || traitGroup.trait)
                    ? <div key={`trait_group_${key}_${i}`} style={statRowStyle}>
                        <ChoiceComponent editable={traitRule(traitGroup).allowed} lockedReason={this.character.isPlayer ? traitRule(traitGroup).reason : null}
                            chosen={traitGroup.trait}
                            choices={traitGroup.choices.map(choice => new choice())} groupName={traitGroup.name}
                            handleChange={trait => this.do('chooseTrait', { trait })} />
                      </div>
                    : null
            )}

            {/* ── Skills ───────────────────────────────────────────────────── */}
            {sectionDivider}
            {sectionLabel('Skills')}
            <div style={statRowStyle}><VariableComponent showOwner={false} variable={this.character.diplomacy} description="Affects popular support in settlements and trade negotiations. Higher diplomacy reduces rebellion risk." /></div>
            <div style={statRowStyle}><VariableComponent showOwner={false} variable={this.character.strategy} description="Military skill. Affects combat outcomes and raid defence." /></div>
            <div style={statRowStyle}><VariableComponent showOwner={false} variable={this.character.administration} description="Organisational skill. Directly multiplies settlement general productivity via administrative efficiency." /></div>

            {/* ── Attributes ───────────────────────────────────────────────── */}
            {sectionDivider}
            {sectionLabel('Attributes')}
            <div style={statRowStyle}><VariableComponent showOwner={false} variable={this.character.legitimacy} description="How much the population accepts this character as their ruler. Contributes to local legitimacy in all settlements." /></div>
            <div style={statRowStyle}><VariableComponent showOwner={false} variable={this.character.administrativeEfficiency} description="Productivity multiplier applied to all settlements. Equals 0.9 + 0.3 × administration." /></div>

            {/* ── Faction ──────────────────────────────────────────────────── */}
            {sectionDivider}
            {sectionLabel('Faction')}
            <FactionComponent game={this.props.game} faction={this.character.faction} />

        </div>
    }
}
CharacterComponent.contextType = ThemeContext;
