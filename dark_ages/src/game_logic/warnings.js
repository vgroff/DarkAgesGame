import { roundNumber } from './utils';

/**
 * The warnings at the top of the screen (homeless, unemployed, rebellion, food shortage, bankrupt). The first time that
 * one comes up it is also sent as a game message, so this changes the game: the UI calls it whenever it draws the
 * banner, and the command line after every action and day.
 *
 * @returns {{ text: string, color: string }[]}
 */
export function updateWarnings(game) {
    const warnings = [];
    /**
     * Sends the message only the first time that the warning comes up. While it is unread, it follows the numbers ("2
     * unemployed" becomes "4 unemployed" while the player assigns workers on day 1, play test round 3), also in the log
     */
    const warnOnce = (key, message) => {
        if (!game.warningsShown.has(key)) {
            game.warningsShown.add(key);
            game.warningMessages.set(key, message);
            game.addGameMessage(message);
            return;
        }
        const old = game.warningMessages.get(key);
        const index = game.gameMessages.indexOf(old);
        if (old === message || index < 0) return;
        game.gameMessages[index] = message;
        const logged = game.messageLog.slice().reverse().find(({ text }) => text === old);
        if (logged) logged.text = message;
        game.warningMessages.set(key, message);
    };
    /**
     * The warning is gone. If its message hasn't been read yet, it is out of date ("3 unemployed workers" after they got a
     * job): it is taken back, and sent again if the warning comes back. It stays in the message log.
     */
    const takeBack = key => {
        const index = game.gameMessages.indexOf(game.warningMessages.get(key));
        if (index >= 0) {
            game.gameMessages.splice(index, 1);
            game.warningsShown.delete(key);
        }
        game.warningMessages.delete(key);
    };

    // Collect warnings from all player settlements
    for (const settlement of game.settlements) {
        if (!settlement.leader || !settlement.leader.isPlayer) continue;
        const sName = settlement.name;

        if (settlement.homeless && settlement.homeless.currentValue > 0) {
            warnOnce(`homeless_${sName}`, `Warning: ${sName} has ${Math.round(settlement.homeless.currentValue)} homeless people. Build more housing.`);
            warnings.push({ text: `${sName}: ${Math.round(settlement.homeless.currentValue)} homeless`, color: 'orange' });
        } else {
            takeBack(`homeless_${sName}`);
        }
        if (settlement.unemployed && settlement.unemployed.currentValue > 0) {
            warnOnce(`unemployed_${sName}`, `Warning: ${sName} has ${Math.round(settlement.unemployed.currentValue)} unemployed workers.`);
            warnings.push({ text: `${sName}: ${Math.round(settlement.unemployed.currentValue)} unemployed`, color: '#b8a000' });
        } else {
            takeBack(`unemployed_${sName}`);
        }
        if (settlement.totalRebellionSupport && settlement.totalRebellionSupport.currentValue > 0.3) {
            warnOnce(`rebellion_${sName}`, `Warning: ${sName} is at risk of rebellion! Improve happiness or legitimacy.`);
            warnings.push({ text: `${sName}: rebellion risk ${Math.round(settlement.totalRebellionSupport.currentValue * 100)}%`, color: 'red' });
        } else {
            takeBack(`rebellion_${sName}`);
        }
        // Starvation: less than half of the ideal food ration, and less than the ration that the player chose. A low ration that
        // was chosen, with food in store, is no shortage.
        const foodIdx = settlement.rationResources ? settlement.rationResources.findIndex(r => r.name === 'food') : -1;
        const achieved = foodIdx >= 0 && settlement.rationsAchieved[foodIdx];
        const ideal = foodIdx >= 0 && settlement.idealRations[foodIdx];
        const demanded = foodIdx >= 0 && settlement.rationsDemanded[foodIdx];
        if (achieved && ideal && demanded && achieved.currentValue < ideal.currentValue * 0.5
            && achieved.currentValue < 0.99 * demanded.currentValue * ideal.currentValue) {
            warnOnce(`starvation_${sName}`, `Warning: ${sName} is experiencing food shortages!`);
            warnings.push({ text: `${sName}: food shortage!`, color: 'red' });
        } else {
            takeBack(`starvation_${sName}`);
        }
    }

    // Bankruptcy warning (global). Sent again each time the faction goes bankrupt.
    if (game.bankrupt && game.bankrupt.currentValue === 1) {
        warnOnce('bankrupt', 'Warning: You are bankrupt! Market purchases are disabled.');
        warnings.push({ text: 'BANKRUPT — market purchases disabled', color: 'red' });
    } else if (game.warningsShown.has('bankrupt')) {
        game.warningsShown.delete('bankrupt');
        // The purchases that were chosen come back by themselves, which the player may have forgotten
        const resumed = game.settlements.filter(settlement => settlement.leader && settlement.leader.isPlayer).flatMap(settlement =>
            settlement.market.marketResources.filter(({ buyProp }) => buyProp.baseValue > 0)
                .map(({ resource, buyProp }) => `${resource.name} (${roundNumber(buyProp.baseValue, 2)} per inhabitant per day${game.settlements.length > 1 ? ` in ${settlement.name}` : ''})`));
        if (resumed.length > 0) {
            game.addGameMessage(`You are no longer bankrupt, so the market buys again what you chose: ${resumed.join(', ')}.`);
        }
    }
    return warnings;
}
