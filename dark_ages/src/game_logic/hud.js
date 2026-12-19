import UIBase from './UIBase';
import { CumulatorComponent, VariableComponent } from './UIUtils';
import { TimerComponent } from './timer';
import Button from '@mui/material/Button';
import config from './config.js'
import Grid from  '@mui/material/Grid';
import { playerActions } from './playerActions';
import { CustomTooltip, titleCase } from './utils';
import { successToQualityText } from './rolling';
import { Logger } from './logger';
import { ThemeContext } from './theme';
import { daysInYear, daysInSeason, nextSeason, coalNeedFactors } from './seasons';
import { Resources } from './settlement/resource';

/** The text before the coal factor of the next season: "Winter in 3 days", "Spring tomorrow" (open question 38) */
export function seasonCountdownText(clockValue) {
    const { season, inDays } = nextSeason(clockValue);
    return `${titleCase(season)} ${inDays === 1 ? 'tomorrow' : `in ${inDays} days`}`;
}

/** Longer than this, a countdown means nothing: the daily change (of the treasury, food or coal) will be different long before */
export const COUNTDOWN_LIMIT = 3 * daysInYear;
/**
 * The day on which the treasury goes below 0 at today's rate, counted from today (1 is tomorrow), or null if it doesn't, or
 * only after COUNTDOWN_LIMIT days. The treasury changes at the end of each day.
 */
export function daysUntilBankrupt(treasury) {
    if (!(treasury.expectedChange < 0 && treasury.baseValue > 0)) return null;
    const days = Math.floor(treasury.baseValue / Math.abs(treasury.expectedChange)) + 1;
    return days > COUNTDOWN_LIMIT ? null : days;
}
/**
 * The first day on which a stock (the `amount` Cumulator of a storage) is short of what is used, at today's rate, counted
 * from today (1 is tomorrow), or null if it doesn't run out, or only after COUNTDOWN_LIMIT days (question 96). Unlike the
 * gold, which runs out when it would go below 0, a stock runs out on the day that it can't cover the day's use: the stock
 * at the start of day k is baseValue + k × expectedChange, which is short when it is less than -expectedChange.
 */
export function daysUntilRunsOut(amount) {
    if (!(amount.expectedChange < 0 && amount.baseValue > 0)) return null;
    const days = Math.max(1, Math.floor(amount.baseValue / -amount.expectedChange + 1e-9)); // 1e-9: 0.3 / 0.1 is 2.999...
    return days > COUNTDOWN_LIMIT ? null : days;
}
/** The goods with a countdown in the HUD, as the gold has one */
export const COUNTDOWN_RESOURCES = [Resources.food, Resources.coal];
/** The countdowns of food and coal of the player's settlements: { text, days } */
export function getStockCountdowns(game) {
    const settlements = game ? game.settlements.filter(settlement => settlement.leader && settlement.leader.isPlayer) : [];
    return settlements.flatMap(settlement => COUNTDOWN_RESOURCES.map(resource => {
        const storage = settlement.resourceStorages.find(storage => storage.resource === resource);
        const days = storage ? daysUntilRunsOut(storage.amount) : null;
        if (days === null) return null;
        const what = `${titleCase(resource.name)}${settlements.length > 1 ? ` in ${settlement.name}` : ''}`;
        return { days, text: days === 1 ? `${what} runs out tomorrow` : `${what} runs out in ~${days} days` };
    })).filter(Boolean);
}
/** Red within 10 days, orange within 30, then yellow */
const countdownColor = days => days < 10 ? '#ff4444' : days < 30 ? 'orange' : '#b8a000';


class HUD extends UIBase {
    constructor(props) {
        super(props);
        this.harvestEvent = props.harvestEvent;
        this.addVariables([this.props.treasury, this.props.gameClock]);
        // The stocks of the countdowns, which change with what the player does (rations, workers, the market) during the day
        const settlements = props.game ? props.game.settlements : [];
        this.addVariableGetters(settlements.flatMap((settlement, i) => COUNTDOWN_RESOURCES.map(resource => ({
            key: `${resource.name} ${i}`,
            get: props => props.game.settlements[i].resourceStorages.find(storage => storage.resource === resource)?.amount,
        }))));
    }
    childRender() {
        const theme = this.context;
        const c = theme ? theme.colors : null;

        let harvestQuality = successToQualityText(this.props.harvestEvent.occurrence.harvestSuccess);

        // HUD buttons — larger, filled with accent colour when active so they stand out
        const activeHudBtnSx = c ? {
            backgroundColor: c.accent,
            color: c.accentText,
            fontSize: '15px',
            padding: '5px 18px',
            fontFamily: 'serif',
            letterSpacing: '0.03em',
            border: `1px solid ${c.accent}`,
            '&:hover': { backgroundColor: c.accentHover, borderColor: c.accentHover },
        } : { fontSize: '15px', padding: '5px 18px' };

        const disabledHudBtnSx = c ? {
            backgroundColor: 'transparent',
            color: c.textMuted,
            fontSize: '15px',
            padding: '5px 18px',
            fontFamily: 'serif',
            letterSpacing: '0.03em',
            border: `1px solid ${c.borderLight}`,
            '&.Mui-disabled': { color: c.textMuted, borderColor: c.borderLight },
        } : { fontSize: '15px', padding: '5px 18px' };

        const isForceStopped = this.props.gameClock.isForceStopped();
        const clockButton = (action, label, args) => {
            const { allowed } = action.can(this.props.game, args);
            return <span>{/* The tooltip doesn't work on a disabled button itself */}
                <Button
                    variant={allowed ? 'contained' : 'disabled'}
                    disabled={!allowed}
                    onClick={() => { action.do(this.props.game, args); this.forceUpdate(); }}
                    sx={allowed ? activeHudBtnSx : disabledHudBtnSx}
                >{label}</Button>
            </span>;
        };

        const timerStyle = {
            color: c ? c.hudText : 'inherit',
            fontSize: '18px',
            fontFamily: 'serif',
            letterSpacing: '0.04em',
            fontWeight: 'bold',
        };

        const harvestStyle = {
            color: c ? c.hudText : '#888',
            fontSize: '18px',
            fontWeight: 'bold',
            cursor: 'pointer',
            opacity: 0.9,
        };

        const treasuryStyle = {
            color: c ? c.hudText : 'inherit',
            fontSize: '22px',
            fontWeight: 'bold',
            fontFamily: 'serif',
            letterSpacing: '0.03em',
        };

        const forceStopTooltip = isForceStopped
            ? ['Game clock force stopped by: '].concat(this.props.gameClock.forceStops)
            : null;

        return (
            <Grid container spacing={2}>
                <Grid item xs={6} style={{ textAlign: 'center', margin: 'auto' }}>
                    <Grid container spacing={1} style={{ textAlign: 'center', margin: 'auto' }}>
                        <Grid item xs={12} style={{ textAlign: 'center', margin: 'auto' }}>
                            <span style={timerStyle}>
                                <TimerComponent variable={this.props.gameClock} unit='days' meaning='current day'/>
                            </span>
                            <br />
                            <CustomTooltip
                                items={this.props.harvestEvent.getText()}
                                style={{ textAlign: 'center', alignItems: 'center', justifyContent: 'center' }}
                            >
                                <span
                                    style={harvestStyle}
                                    onClick={() => { Logger.setInspect(this.props.harvestEvent); }}
                                >
                                    Harvest this year: {titleCase(harvestQuality)}
                                </span>
                            </CustomTooltip>
                            <br />
                            <span style={{ ...harvestStyle, fontSize: '15px', cursor: 'default' }}>
                                {seasonCountdownText(this.props.gameClock.currentValue)} (coal ×<VariableComponent
                                    variable={coalNeedFactors[nextSeason(this.props.gameClock.currentValue).season]} showName={false} showOwner={false}
                                    description={`A year is ${daysInYear} days, each season ${daysInSeason}. People need this much coal per person in the next season, compared to spring and autumn: the ideal coal ration changes on its first day.`}
                                />)
                            </span>
                        </Grid>

                        {/* Play button — active (filled) when clock is stopped and not force-stopped */}
                        <Grid item xs={4} style={{ textAlign: 'center', margin: 'auto' }}>
                            <CustomTooltip
                                items={forceStopTooltip || ['Play']}
                                style={{ textAlign: 'center', alignItems: 'center', justifyContent: 'center' }}
                            >
                                {clockButton(playerActions.play, '▶ Play')}
                            </CustomTooltip>
                        </Grid>

                        {/* Pause button — active (filled) when clock is running */}
                        <Grid item xs={4} style={{ textAlign: 'center', margin: 'auto' }}>
                            <CustomTooltip
                                items={forceStopTooltip || ['Pause']}
                                style={{ textAlign: 'center', alignItems: 'center', justifyContent: 'center' }}
                            >
                                {clockButton(playerActions.pause, '⏸ Pause')}
                            </CustomTooltip>
                        </Grid>

                        {/* Next Day button — active when clock is stopped */}
                        <Grid item xs={4} style={{ textAlign: 'center', margin: 'auto' }}>
                            <CustomTooltip
                                items={forceStopTooltip || ['Next Day']}
                                style={{ textAlign: 'center', alignItems: 'center', justifyContent: 'center' }}
                            >
                                {clockButton(playerActions.nextDay, '🌅 Next Day')}
                            </CustomTooltip>
                        </Grid>

                        {/* Only before the first day has passed, and only if the app can swap the game */}
                        {this.props.replaceGame && playerActions.startOver.can(this.props.game).allowed &&
                            <Grid item xs={12} style={{ textAlign: 'center', margin: 'auto' }}>
                                <CustomTooltip
                                    items={['The same start again: the same names and village, and the traits are chosen again']}
                                    style={{ textAlign: 'center', alignItems: 'center', justifyContent: 'center' }}
                                >
                                    {clockButton(playerActions.startOver, '↺ Start day 1 again', { replaceGame: this.props.replaceGame })}
                                </CustomTooltip>
                            </Grid>}
                    </Grid>
                </Grid>

                <Grid item xs={6} style={{ textAlign: 'center', margin: 'auto' }}>
                    <span style={treasuryStyle}>
                        🪙 <CumulatorComponent variable={this.props.treasury} timer={this.props.gameClock}/>
                    </span>
                    {/* §7.4 Treasury countdown: show days until bankruptcy when declining */}
                    {(() => {
                        const daysLeft = daysUntilBankrupt(this.props.treasury);
                        if (daysLeft !== null) {
                            return (
                                <span style={{ fontSize: '13px', color: countdownColor(daysLeft), fontWeight: 'bold', display: 'block' }}>
                                    {/* Purchases stop when the gold runs out (question 35), so only one-off costs can make you bankrupt */}{daysLeft === 1 ? 'Gold runs out tomorrow' : `Gold runs out in ~${daysLeft} days`}
                                </span>
                            );
                        }
                        return null;
                    })()}
                    {/* The same countdown for food and coal (question 96) */}
                    {getStockCountdowns(this.props.game).map(({ text, days }) =>
                        <span key={text} style={{ fontSize: '13px', color: countdownColor(days), fontWeight: 'bold', display: 'block' }}>{text}</span>)}
                </Grid>
            </Grid>
        );
    }
}

HUD.contextType = ThemeContext;

export default HUD;
