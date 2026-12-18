import React from "react";
import { Button, Grid, Typography } from "@mui/material";
import { DraggableModal } from "../DraggableModal";
import { playerActions } from "../playerActions";
import { failureText, majorFailureText, majorSuccessText, successText } from "../rolling";
import { VariableComponent } from "../UIUtils";
import { HTMLTooltip, roundNumber } from "../utils";
import { BOW_EFFECTIVENESS, MANOEUVRES } from "./battle";
import { RaidReport, ReportPanel, TextWithVariables } from "./RaidReport";

const grey = { color: '#888' };
const percentage = chance => `${Math.round(chance * 100)}%`;

/** A battle is shown instead of its event, until the player closes the report at the end. */
export function BattleUI({ game, event, onChange }) {
    const { battle } = event.occurrence;
    const act = move => { playerActions.battleMove.do(game, { event, move }); onChange(); };
    const close = () => { playerActions.closeBattleReport.do(game, { event }); onChange(); };
    return <DraggableModal title={`⚔ Battle: ${event.name}`} width={700} minWidth={400} minHeight={300}>
        <BattleStatus battle={battle} />
        <Grid container spacing={2} sx={{ mb: 1 }}>
            <Grid item xs={6}><ArmyPanel army={battle.playerArmy} label='🛡 Your forces' strategyDescription="Your leader's strategy skill. Used for skirmish positioning rolls and manoeuvre checks. Higher = better chance of gaining ground advantage." /></Grid>
            <Grid item xs={6}><ArmyPanel army={battle.enemyArmy} label='💀 Enemy forces' strategyDescription="Enemy leader's strategy skill. Used for skirmish positioning rolls." /></Grid>
        </Grid>
        {battle.lastRoll && <LastRoll {...battle.lastRoll} />}
        <BattleLog log={battle.log} />
        {battle.ended ? <BattleReport battle={battle} onClose={close} /> : <BattleActions battle={battle} act={act} fleeing={event.describeFleeing?.()} />}
    </DraggableModal>;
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

function ArmyPanel({ army: { bows, melee, totalStrength, strategySkill }, label, strategyDescription }) {
    const renderRow = (name, variable, description, extraText, style = { fontSize: '14px' }) =>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginBottom: '4px' }}>
            <span style={{ ...grey, fontSize: '11px', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{name}</span>
            <VariableComponent variable={variable} showName={false} showOwner={false} style={style} description={description} />
            {extraText && <span style={{ ...grey, fontSize: '12px' }}>({extraText})</span>}
        </div>;
    return <div>
        <div style={{ fontWeight: 'bold', marginBottom: '6px' }}>{label}</div>
        {renderRow('🏹 Bow', bows.strength, `${bows.count} archers remaining (of ${bows.startingCount} starting). Bow strength = sum of all archer unit attack values, scaled by casualties.`,
            `${bows.count} archers`)}
        {renderRow('⚔ Melee', melee.strength, `${melee.count} fighters remaining (of ${melee.startingCount} starting). Melee strength = sum of all melee unit attack values, scaled by casualties.`,
            `${melee.count} fighters`)}
        {renderRow('Total', totalStrength, 'Total combat strength = bow strength + melee strength.', null, { fontSize: '15px', fontWeight: 'bold' })}
        {renderRow('Strategy', strategySkill, strategyDescription)}
    </div>;
}

function LastRoll({ player, enemy }) {
    const getColor = roll => roll === majorSuccessText ? '#1a7a1a' : roll === successText ? '#2e7d32' : roll === failureText ? '#b26a00' : '#c62828';
    const renderRoll = (name, { roll, chance }) => <div>
        {name}: <span style={{ color: getColor(roll), fontWeight: 'bold' }}>{roll}</span>
        <span style={grey}> (success chance: {percentage(chance)})</span>
    </div>;
    return <div style={{ backgroundColor: '#f0f4ff', border: '1px solid #c5cae9', borderRadius: '4px', padding: '6px 10px', marginBottom: '8px', fontSize: '12px' }}>
        <div style={{ fontWeight: 'bold', marginBottom: '3px', color: '#444' }}>{enemy ? 'Last skirmish strategy roll' : 'Last manoeuvre roll'}</div>
        {renderRoll('Your general', player)}
        {enemy && renderRoll('Enemy leader', enemy)}
    </div>;
}

/** Newest entry first */
function BattleLog({ log }) {
    return <div style={{ maxHeight: '150px', overflowY: 'auto', backgroundColor: '#f5f5f5', padding: '8px', borderRadius: '4px',
        marginBottom: '12px', fontSize: '12px', lineHeight: '1.6' }}>
        {log.slice().reverse().map((entry, i) => <div key={i}><LogEntry entry={entry} /></div>)}
    </div>;
}

/** The numbers can be hovered over */
const LogEntry = ({ entry: { text, vars } }) => <TextWithVariables text={text} vars={vars} />;

function BattleReport({ battle: { playerWon, playerFled, killed, injured, report: { casualties, weapons, raidSummary }, ...battle }, onClose }) {
    const separator = <span style={{ ...grey, margin: '0 8px' }}>·</span>;
    const number = (variable, description) => <VariableComponent variable={variable} showName={false} showOwner={false} style={{ display: 'inline' }} description={description} />;
    return <div>
        <Typography sx={{ color: playerWon ? 'green' : 'red', fontWeight: 'bold', mb: 1 }}>
            {playerWon ? '⚔ Victory!' : playerFled ? '🏃 Fled' : '💀 Defeat'}
        </Typography>
        {casualties > 0 && <ReportPanel title="Your casualties" background="#fff8f0" border="#e0c8a0" color="#5a3e00">
            <span style={{ color: '#c62828' }}>⚰ {number(killed, 'Soldiers who fell and died. They leave the army and the population, and their weapons are lost unless you won.')} killed</span>{separator}
            <span style={{ color: '#b26a00' }}>🩹 {number(injured, 'Soldiers who fell but survived. They stay in the army.')} injured (will recover)</span>{separator}
            <span style={{ color: '#555' }}>{number(battle.casualties, 'Soldiers who fell in the battle')} total casualties</span>
            {weapons.map(({ name, recovered, broken, didNotFit }) =>
                <div key={name} style={{ marginTop: '4px' }}>⚒ {name} of the dead: {recovered} recovered, {broken} broken
                    {didNotFit > 0 && ` (${roundNumber(didNotFit)} did not fit in the storage, and are sold as far as the trade limit allows)`}</div>)}
        </ReportPanel>}
        {casualties === 0 && playerWon && <div style={{ fontSize: '13px', color: '#2e7d32', marginBottom: '10px' }}>
            No casualties — your forces emerged unscathed!
        </div>}
        {raidSummary && <RaidReport raid={raidSummary} />}
        {playerWon && <ReportPanel background="#f0fff0" border="#a0d0a0" color="#1a5c1a">
            🛡 The bandits were repelled — your settlement is safe.
        </ReportPanel>}
        <Button variant='outlined' onClick={onClose}>Close battle report</Button>
    </div>;
}

function BattleActions({ battle: { phase, playerArmy, enemyArmy }, act, fleeing }) {
    const chance = army => <VariableComponent variable={army.strategyChance} showName={false} showOwner={false} style={{ display: 'inline' }} />;
    const { inMelee, whileAdvancing, atAdvancingTroops } = BOW_EFFECTIVENESS;
    const describeManoeuvre = (roll, color) => <><span style={{ color }}>{roll[0].toUpperCase() + roll.slice(1)}: {MANOEUVRES[roll].groundChange > 0 ? '+' : '−'}{percentage(Math.abs(MANOEUVRES[roll].groundChange))} ground advantage</span><br/></>;
    const renderAction = (action, name, explanation) =>
        <HTMLTooltip key={action} title={<div><div style={{ fontWeight: 'bold', marginBottom: '4px' }}>{name}</div>{explanation}</div>}>
            <Button variant='outlined' onClick={() => act(action)}>{name}</Button>
        </HTMLTooltip>;
    return <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {phase === 'skirmish' ? <>
            {renderAction('skirmish', 'Continue skirmishing', <>
                <div>Both sides' archers exchange fire. Your general and the enemy leader each make a strategy roll to gain ground advantage.</div>
                <div style={{ marginTop: '4px', color: '#555' }}>Your chance of success: {chance(playerArmy)}</div>
                <div style={{ color: '#555' }}>The enemy's chance of success: {chance(enemyArmy)}</div>
            </>)}
            {renderAction('move_in', 'Move in (melee)',
                <div>Your infantry advances. Your archers fire at reduced effectiveness ({percentage(whileAdvancing.value)}) while the enemy archers fire at increased effectiveness ({percentage(atAdvancingTroops.value)}) during the charge.</div>)}
        </> : <>
            {renderAction('clash', 'Hold the line',
                <div>Both sides fight in place. Archers fire at {percentage(inMelee.value)} effectiveness into the melee. Casualties are proportional to relative attack strength.</div>)}
            {renderAction('manoeuvre', 'Attempt a manoeuvre (strategy check)', <>
                <div>Your general attempts a flanking move or tactical repositioning. Rolls against your strategy skill.</div>
                <div style={{ marginTop: '4px', color: '#555' }}>Your strategy: <VariableComponent variable={playerArmy.strategySkill} showName={false} showOwner={false} /></div>
                <div style={{ color: '#555' }}>Chance of success: {chance(playerArmy)}</div>
                <div style={{ marginTop: '4px' }}>
                    {describeManoeuvre(majorSuccessText, '#1a7a1a')}
                    {describeManoeuvre(successText, '#2e7d32')}
                    {describeManoeuvre(failureText, '#b26a00')}
                    {describeManoeuvre(majorFailureText, '#c62828')}
                </div>
                <div style={{ marginTop: '4px', color: '#555' }}>Melee combat also resolves this round.</div>
            </>)}
        </>}
        <HTMLTooltip title={<div><div style={{ fontWeight: 'bold', marginBottom: '4px' }}>Flee</div>{fleeing || 'The battle ends, and you lose it.'}</div>}>
            <Button variant='outlined' color='error' onClick={() => act('flee')}>Flee</Button>
        </HTMLTooltip>
    </div>;
}
