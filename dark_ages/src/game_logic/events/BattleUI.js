import React from "react";
import { Button, Grid, Typography } from "@mui/material";
import { DraggableModal } from "../DraggableModal";
import { failureText, majorSuccessText, successText } from "../rolling";
import { VariableComponent } from "../UIUtils";
import { HTMLTooltip } from "../utils";
import { RaidReport, ReportPanel } from "./RaidReport";

const grey = { color: '#888' };
const getStrategyChance = army => Math.min(0.85, Math.max(0.1, army.strategySkill.currentValue));
const percentage = chance => `${Math.round(chance * 100)}%`;

/** A battle is shown instead of its event, until the player closes the report at the end. */
export class BattleUI extends React.Component {
    render() {
        const { event } = this.props;
        const battle = event._battleState;
        if (!battle) return null;
        const act = action => { event.advanceBattle(action); this.forceUpdate(); };
        const close = () => { event.closeBattleReport(); this.forceUpdate(); };
        return <DraggableModal title={`⚔ Battle: ${event.name}`} width={700} minWidth={400} minHeight={300}>
            <BattleStatus battle={battle} />
            <Grid container spacing={2} sx={{ mb: 1 }}>
                <Grid item xs={6}><ArmyPanel army={battle.playerArmy} label='🛡 Your forces' /></Grid>
                <Grid item xs={6}><ArmyPanel army={battle.enemyArmy} label='💀 Enemy forces' /></Grid>
            </Grid>
            {battle.lastSkirmishRoll && <LastRoll roll={battle.lastSkirmishRoll} />}
            <BattleLog log={battle.log} />
            {battle.ended ? <BattleReport battle={battle} onClose={close} /> : <BattleActions battle={battle} act={act} />}
        </DraggableModal>;
    }
}

function BattleStatus({ battle: { phase, round, groundAdvantage } }) {
    const value = groundAdvantage.currentValue;
    const color = value > 0.05 ? '#1a7a1a' : value < -0.05 ? '#c62828' : '#555';
    return <div style={{ display: 'flex', gap: '16px', alignItems: 'center', marginBottom: '10px', backgroundColor: '#fafafa',
        border: '1px solid #e0e0e0', borderRadius: '4px', padding: '6px 12px', fontSize: '13px' }}>
        <span>Phase: <strong>{phase}</strong></span>
        <span>Round: <strong>{round}</strong></span>
        <span>Ground advantage:&nbsp;
            <VariableComponent variable={groundAdvantage} showName={false} showOwner={false}
                style={{ color, fontWeight: 'bold', display: 'inline' }}
                description="Affects bow effectiveness and melee combat. Positive = your advantage, negative = enemy advantage. Range: −50% to +50%." />
        </span>
    </div>;
}

function ArmyPanel({ army, label }) {
    const renderRow = (name, variable, description, extraText, style = { fontSize: '14px' }) =>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginBottom: '4px' }}>
            <span style={{ ...grey, fontSize: '11px', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{name}</span>
            <VariableComponent variable={variable} showName={false} showOwner={false} style={style} description={description} />
            {extraText && <span style={{ ...grey, fontSize: '12px' }}>({extraText})</span>}
        </div>;
    return <div>
        <div style={{ fontWeight: 'bold', marginBottom: '6px' }}>{label}</div>
        {renderRow('🏹 Bow', army.bowStrength, `${army.bowCount} archers remaining (of ${army.startingBowCount} starting). Bow strength = sum of all archer unit attack values, scaled by casualties.`,
            `${army.bowCount} archers`)}
        {renderRow('⚔ Melee', army.meleeStrength, `${army.meleeCount} fighters remaining (of ${army.startingMeleeCount} starting). Melee strength = sum of all melee unit attack values, scaled by casualties.`,
            `${army.meleeCount} fighters`)}
        {renderRow('Total', army.totalStrength, 'Total combat strength = bow strength + melee strength.', null, { fontSize: '15px', fontWeight: 'bold' })}
        {renderRow('Strategy', army.strategySkill, army.isPlayer
            ? "Your leader's strategy skill. Used for skirmish positioning rolls and manoeuvre checks. Higher = better chance of gaining ground advantage."
            : "Enemy leader's strategy skill. Used for skirmish positioning rolls.")}
    </div>;
}

function LastRoll({ roll: { playerStratRoll, enemyStratRoll, playerStratChance, enemyStratChance, isManoeuvre } }) {
    const getColor = roll => roll === majorSuccessText ? '#1a7a1a' : roll === successText ? '#2e7d32' : roll === failureText ? '#b26a00' : '#c62828';
    const renderRoll = (name, roll, chance) => <div>
        {name}: <span style={{ color: getColor(roll), fontWeight: 'bold' }}>{roll}</span>
        <span style={grey}> (success chance: {percentage(chance)})</span>
    </div>;
    return <div style={{ backgroundColor: '#f0f4ff', border: '1px solid #c5cae9', borderRadius: '4px', padding: '6px 10px', marginBottom: '8px', fontSize: '12px' }}>
        <div style={{ fontWeight: 'bold', marginBottom: '3px', color: '#444' }}>{isManoeuvre ? 'Last manoeuvre roll' : 'Last skirmish strategy roll'}</div>
        {renderRoll('Your general', playerStratRoll, playerStratChance)}
        {enemyStratRoll !== null && renderRoll('Enemy leader', enemyStratRoll, enemyStratChance)}
    </div>;
}

/** Newest entry first */
function BattleLog({ log }) {
    return <div style={{ maxHeight: '150px', overflowY: 'auto', backgroundColor: '#f5f5f5', padding: '8px', borderRadius: '4px',
        marginBottom: '12px', fontSize: '12px', lineHeight: '1.6' }}>
        {log.slice().reverse().map((entry, i) => <div key={i}><LogEntry entry={entry} /></div>)}
    </div>;
}

/** Replaces each {key} in the text by the Variable with that key, so that the player can hover over the numbers. */
function LogEntry({ entry: { text, vars } }) {
    return text.split(/(\{\w+\})/g).map((part, i) => {
        const variable = vars[part.slice(1, -1)];
        return variable ? <VariableComponent key={i} variable={variable} showName={false} showOwner={false} style={{ fontSize: '12px', display: 'inline' }} />
            : <span key={i}>{part}</span>;
    });
}

function BattleReport({ battle: { playerWon, playerFled, totalCasualties, totalDead, totalInjured, raidSummary }, onClose }) {
    const separator = <span style={{ ...grey, margin: '0 8px' }}>·</span>;
    return <div>
        <Typography sx={{ color: playerWon ? 'green' : 'red', fontWeight: 'bold', mb: 1 }}>
            {playerWon ? '⚔ Victory!' : playerFled ? '🏃 Fled' : '💀 Defeat'}
        </Typography>
        {totalCasualties > 0 && <ReportPanel title="Your casualties" background="#fff8f0" border="#e0c8a0" color="#5a3e00">
            <span style={{ color: '#c62828' }}>⚰ {totalDead} killed</span>{separator}
            <span style={{ color: '#b26a00' }}>🩹 {totalInjured} injured (will recover)</span>{separator}
            <span style={{ color: '#555' }}>{totalCasualties} total casualties</span>
        </ReportPanel>}
        {totalCasualties === 0 && playerWon && <div style={{ fontSize: '13px', color: '#2e7d32', marginBottom: '10px' }}>
            No casualties — your forces emerged unscathed!
        </div>}
        {raidSummary && <RaidReport raid={raidSummary} />}
        {playerWon && <ReportPanel background="#f0fff0" border="#a0d0a0" color="#1a5c1a">
            🛡 The bandits were repelled — your settlement is safe.
        </ReportPanel>}
        <Button variant='outlined' onClick={onClose}>Close battle report</Button>
    </div>;
}

function BattleActions({ battle: { phase, playerArmy, enemyArmy }, act }) {
    const renderAction = (action, name, explanation) =>
        <HTMLTooltip key={action} title={<div><div style={{ fontWeight: 'bold', marginBottom: '4px' }}>{name}</div>{explanation}</div>}>
            <Button variant='outlined' onClick={() => act(action)}>{name}</Button>
        </HTMLTooltip>;
    return <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {phase === 'skirmish' ? <>
            {renderAction('skirmish', 'Continue skirmishing', <>
                <div>Both sides' archers exchange fire. Your general and the enemy leader each make a strategy roll to gain ground advantage.</div>
                <div style={{ marginTop: '4px', color: '#555' }}>Your strategy chance: {percentage(getStrategyChance(playerArmy))}</div>
                <div style={{ color: '#555' }}>Enemy strategy chance: {percentage(getStrategyChance(enemyArmy))}</div>
            </>)}
            {renderAction('move_in', 'Move in (melee)',
                <div>Your infantry advances. Your archers fire at reduced effectiveness (20%) while the enemy archers fire at increased effectiveness (50%) during the charge.</div>)}
        </> : <>
            {renderAction('clash', 'Hold the line',
                <div>Both sides fight in place. Archers fire at 40% effectiveness into the melee. Casualties are proportional to relative attack strength.</div>)}
            {renderAction('manoeuvre', 'Attempt a manoeuvre (strategy check)', <>
                <div>Your general attempts a flanking move or tactical repositioning. Rolls against your strategy skill.</div>
                <div style={{ marginTop: '4px', color: '#555' }}>Your strategy: <VariableComponent variable={playerArmy.strategySkill} showName={false} showOwner={false} /></div>
                <div style={{ color: '#555' }}>Success chance: {percentage(getStrategyChance(playerArmy))}</div>
                <div style={{ marginTop: '4px' }}>
                    <span style={{ color: '#1a7a1a' }}>Major success: +25% ground advantage</span><br/>
                    <span style={{ color: '#2e7d32' }}>Success: +15% ground advantage</span><br/>
                    <span style={{ color: '#b26a00' }}>Failure: −5% ground advantage</span><br/>
                    <span style={{ color: '#c62828' }}>Major failure: −15% ground advantage</span>
                </div>
                <div style={{ marginTop: '4px', color: '#555' }}>Melee combat also resolves this round.</div>
            </>)}
        </>}
        <Button variant='outlined' color='error' onClick={() => act('flee')}>Flee</Button>
    </div>;
}
