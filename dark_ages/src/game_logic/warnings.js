/**
 * The warnings at the top of the screen (homeless, unemployed, rebellion, food shortage, bankrupt). The first time that
 * one comes up it is also sent as a game message, so this changes the game: the UI calls it whenever it draws the
 * banner, and the command line after every action and day.
 *
 * @returns {{ text: string, color: string }[]}
 */
export function updateWarnings(game) {
    const warnings = [];
    /** Sends the message only the first time that the warning comes up */
    const warnOnce = (key, message) => {
        if (!game.warningsShown.has(key)) {
            game.warningsShown.add(key);
            game.addGameMessage(message);
        }
    };

    // Collect warnings from all player settlements
    for (const settlement of game.settlements) {
        if (!settlement.leader || !settlement.leader.isPlayer) continue;
        const sName = settlement.name;

        if (settlement.homeless && settlement.homeless.currentValue > 0) {
            warnOnce(`homeless_${sName}`, `Warning: ${sName} has ${Math.round(settlement.homeless.currentValue)} homeless people. Build more housing.`);
            warnings.push({ text: `${sName}: ${Math.round(settlement.homeless.currentValue)} homeless`, color: 'orange' });
        }
        if (settlement.unemployed && settlement.unemployed.currentValue > 0) {
            warnOnce(`unemployed_${sName}`, `Warning: ${sName} has ${Math.round(settlement.unemployed.currentValue)} unemployed workers.`);
            warnings.push({ text: `${sName}: ${Math.round(settlement.unemployed.currentValue)} unemployed`, color: '#b8a000' });
        }
        if (settlement.totalRebellionSupport && settlement.totalRebellionSupport.currentValue > 0.3) {
            warnOnce(`rebellion_${sName}`, `Warning: ${sName} is at risk of rebellion! Improve happiness or legitimacy.`);
            warnings.push({ text: `${sName}: rebellion risk ${Math.round(settlement.totalRebellionSupport.currentValue * 100)}%`, color: 'red' });
        }
        // Starvation: less than half of the ideal food ration
        if (settlement.rationsAchieved && settlement.idealRations && settlement.rationResources) {
            const foodIdx = settlement.rationResources.findIndex(r => r.name === 'food');
            if (foodIdx >= 0) {
                const achieved = settlement.rationsAchieved[foodIdx];
                const ideal = settlement.idealRations[foodIdx];
                if (achieved && ideal && achieved.currentValue < ideal.currentValue * 0.5) {
                    warnOnce(`starvation_${sName}`, `Warning: ${sName} is experiencing food shortages!`);
                    warnings.push({ text: `${sName}: food shortage!`, color: 'red' });
                }
            }
        }
    }

    // Bankruptcy warning (global). Sent again each time the faction goes bankrupt.
    if (game.bankrupt && game.bankrupt.currentValue === 1) {
        warnOnce('bankrupt', 'Warning: You are bankrupt! Market purchases are disabled.');
        warnings.push({ text: 'BANKRUPT — market purchases disabled', color: 'red' });
    } else if (game.warningsShown.has('bankrupt')) {
        game.warningsShown.delete('bankrupt');
    }
    return warnings;
}
