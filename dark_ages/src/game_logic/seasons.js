import { Variable } from './variable/variable';
import { VariableModifier, addition, multiplication } from './variable/modifier';

export const spring = 'spring';
export const summer = 'summer';
export const autumn = 'autumn';
export const winter = 'winter';
export const seasons = [spring, summer, autumn, winter];
export const daysInYear = 12;


export function seasonToTempFactor(season) {
    if (season === spring || season === autumn) {
        return 0;
    } else if (season === summer) {
        return 1;
    } else if (season === winter) {
        return -1;
    } else {
        throw Error("not a season")
    }
}

/** Every season has the same number of days: 3 */
export const daysInSeason = daysInYear / seasons.length;

/** The season of a value of the game clock (0 is day 1 of year 1), as the game clock's timeTranslator says it */
export function seasonOfClock(clockValue) {
    const dayOfYear = clockValue % daysInYear; // 0 to 11
    return seasons[Math.floor(dayOfYear / daysInSeason)];
}

/** The next season, and in how many days it starts (1 is tomorrow), from a value of the game clock */
export function nextSeason(clockValue) {
    const dayOfYear = clockValue % daysInYear;
    const index = Math.floor(dayOfYear / daysInSeason);
    return { season: seasons[(index + 1) % seasons.length], inDays: (index + 1) * daysInSeason - dayOfYear };
}

/** How much less coal people need per step of warmth (seasonToTempFactor): +1 in summer, -1 in winter */
export const coalNeedPerWarmth = 0.5;

/** The coal that people need per person in a season, compared to spring and autumn: 1.5 in winter, 0.5 in summer */
export function coalNeedFactor(season) {
    return 1 - coalNeedPerWarmth * seasonToTempFactor(season);
}

/**
 * coalNeedFactor() as Variables, one per season, so that the player can see where the number comes from. They never change.
 * Settlement.adjustCoalDemand() sets the ideal coal ration to their value.
 */
export const coalNeedFactors = Object.fromEntries(seasons.map(season => [season, new Variable({
    name: `coal needed in ${season}, compared to spring and autumn`, startingValue: 1, displayRound: 2,
    modifiers: seasonToTempFactor(season) === 0 ? [] : [
        new VariableModifier({ name: `warmth of ${season}`, startingValue: seasonToTempFactor(season), type: addition, modifiers: [
            new VariableModifier({ name: 'less coal needed per step of warmth', startingValue: -coalNeedPerWarmth, type: multiplication }),
        ] }),
    ],
})]));
