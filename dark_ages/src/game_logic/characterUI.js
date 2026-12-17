import React from 'react';
import { Button, FormControl, Grid, InputLabel, MenuItem, Select, TextField } from '@mui/material';
import { Cultures, LEADER_PRESETS, getAllowedReligions } from './character';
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
        this.editable = this.props.editable !== undefined ? this.props.editable : false;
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
                </div>
            );
            tooltipElement = (chosen, label) => (
                <HTMLTooltip title={tooltipTitle} style={{ textAlign: 'center', alignItems: 'center', justifyContent: 'center' }}>
                    <span>{label}</span>
                </HTMLTooltip>
            );
        } else {
            tooltipElement = (chosen, label) => (
                <CustomTooltip items={chosen.getText ? chosen.getText() : []} style={{ textAlign: 'center', alignItems: 'center', justifyContent: 'center' }}>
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
        this.addVariables([props.faction.leader.legitimacy]);
    }
    childRender() {
        this.faction = this.props.faction;
        let privileges = this.faction.privileges;
        let hasMaxPrivileges = this.faction.getNumPrivileges() >= this.faction.numPrivilegesAllowed;
        return <div>
            <div onClick = {() => !this.state.editName ? this.setState({editName: !this.state.editName}) : null}>
                {this.state.editName ? 
                    <TextField id="outlined-basic" label="Name" variant="outlined" defaultValue={this.faction.name} 
                        onChange={(e) => {this.faction.name = e.target.value}} onKeyUp={(event) => event.key==="Enter" ? this.setState({editName: false}) : null}/>
                    : <CustomTooltip items={this.faction.getText()} style={{textAlign:'center', alignItems: "center", justifyContent: "center"}}>
                        <span>Faction: {titleCase(this.faction.name)}<br /><br /></span>
                    </CustomTooltip>}
            </div>
            {privileges.map((privilege, i) => {
                return <span key={`privilege_${privilege.name}`}>{titleCase(privilege.name)}: {privilege.num ? 
                    <CustomTooltip items={privilege.traits[privilege.num - 1].getText()} style={{textAlign:'center', alignItems: "center", justifyContent: "center"}}>
                        <span>{titleCase(privilege.traits[privilege.num - 1].name)} ({privilege.num}/{privilege.traits.length})</span>
                    </CustomTooltip>
                    : <span>None ({privilege.num}/{privilege.traits.length})</span>} 
                <Button variant="outlined" disabled={hasMaxPrivileges || privilege.num >= privilege.traits.length} onClick={(e) => this.faction.changePrivilegeTentatively(i, 1)} sx={{minHeight: "100%", maxHeight: "100%", minWidth: "6px", maxWidth: "6px"}}>+</Button>
                <Button variant="outlined" disabled={!privilege.num} onClick={(e) => this.faction.changePrivilegeTentatively(i, -1)} sx={{minHeight: "100%", maxHeight: "100%", minWidth: "6px", maxWidth: "6px"}}>-</Button>    
                <br /> </span>
            })}
            <Button variant="outlined" disabled={!this.faction.tentativelyChanged} onClick={(e) => this.faction.confirmPrivilegeChanges()}>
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
        const faction = this.props.faction;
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
                                canResearch={faction.canResearch(research)}
                                visible={visible}
                                activateResearch={() => faction.activateResearch(research)}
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
    handleTraitChange(newTrait, oldTrait) {
        if (oldTrait) {
            this.character.removeTrait(oldTrait);
        }
        this.character.addTrait(newTrait);
    }
    handleCultureChange(newCulture, oldCulture) {
        this.character.changeCulture(newCulture);
        this.setState({}); // force re-render so religion dropdown updates to new allowed list
    }
    handleReligionChange(newReligion, oldReligion) {
        this.character.changeReligion(newReligion);
    }
    applyPreset(preset) {
        const groupKeys = Object.keys(this.character.traitGroups);
        preset.traits.forEach((TraitClass, i) => {
            const groupKey = groupKeys[i];
            const oldTrait = this.character.traitGroups[groupKey].trait;
            this.handleTraitChange(new TraitClass(), oldTrait || null);
        });
        this.setState({}); // force re-render to show updated trait selections
    }
    childRender() {
        this.character = this.props.character;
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
                <span onClick={() => !this.state.editName ? this.setState({editName: !this.state.editName}) : null}
                      style={{ cursor: this.character.isPlayer ? 'pointer' : 'default' }}>
                    {this.state.editName
                        ? <TextField id="outlined-basic" label="Name" variant="outlined" size="small"
                            defaultValue={this.character.name}
                            onChange={(e) => {
                                this.character.name = e.target.value;
                                // Mark name as no longer default once the player edits it
                                this.character._nameIsDefault = false;
                            }}
                            onKeyUp={(event) => event.key === "Enter" ? this.setState({editName: false}) : null} />
                        : <span style={{ fontWeight: 'bold' }}>{this.character.name}</span>
                    }
                </span>
            </div>
            <div style={{ ...statRowStyle, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '13px', color: c ? c.textMuted : '#888', minWidth: '52px' }}>Culture:</span>
                <ChoiceComponent key="culture" editable={this.character.isPlayer}
                    chosen={this.character.culture}
                    choices={Object.values(Cultures).map(choice => new choice())}
                    groupName={null}
                    extensive={true}
                    handleChange={(newCulture, oldCulture) => this.handleCultureChange(newCulture, oldCulture)} />
            </div>
            <div style={{ ...statRowStyle, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '13px', color: c ? c.textMuted : '#888', minWidth: '52px' }}>Religion:</span>
                <ChoiceComponent key={`religion_${this.character.culture?.name}`} editable={this.character.isPlayer}
                    chosen={this.character.religion}
                    choices={getAllowedReligions(this.character.culture).map(R => new R())}
                    groupName={null}
                    extensive={true}
                    handleChange={(newReligion, oldReligion) => this.handleReligionChange(newReligion, oldReligion)} />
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
                    <CustomTooltip key={preset.name} items={[preset.description]} style={{textAlign: 'center'}}>
                        <Button variant="outlined" size="small" onClick={() => this.applyPreset(preset)} sx={presetBtnSx}>
                            {preset.name}
                        </Button>
                    </CustomTooltip>
                )}
            </div>}
            {Object.entries(this.character.traitGroups).map(([key, traitGroup], i) =>
                (this.character.isPlayer || traitGroup.trait)
                    ? <div key={`trait_group_${key}_${i}`} style={statRowStyle}>
                        <ChoiceComponent editable={this.character.isPlayer} chosen={traitGroup.trait}
                            choices={traitGroup.choices.map(choice => new choice())} groupName={traitGroup.name}
                            handleChange={(newTrait, oldTrait) => this.handleTraitChange(newTrait, oldTrait)} />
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
            <FactionComponent faction={this.character.faction} />

        </div>
    }
}
CharacterComponent.contextType = ThemeContext;
