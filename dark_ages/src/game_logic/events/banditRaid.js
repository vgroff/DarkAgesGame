import { Logger } from "../logger";
import { failureText, majorSuccessText, rollSuccess, successText, successToTruthy } from "../rolling";
import { daysInYear } from "../seasons";
import { ChangePopulationBonus, SpecificBuildingChangeSizeBonus, TemporaryLocalLegitimacyBonus } from "../settlement/bonus";
import { MilitaryUnits } from "../settlement/military";
import { Variable } from "../UIUtils";
import { applyBattleAftermath, buildBanditArmy, buildPlayerArmy, resolveMeleeRound, resolveSkirmishRound } from "./battle";
import { EventChoice, RegularSettlementEvent } from "./oldEvent";

export class BanditRaid extends RegularSettlementEvent {
    constructor(props) {
        super({
            name: "bandit raid",
            checkEveryAvg: daysInYear * 4,
            variance: 0.4,
            eventDuration: 1,
            forcePause: true,
            ...props
        });
        // Don't fire for first 2 years
        this.bannedUntil = daysInYear * 2;
        this.addGameMessage = props.addGameMessage || null;
        // Fraction of battle casualties that are permanent deaths (rest recover as injured).
        // Default 0.4 (40% die). Set by difficulty slider via scenario → settlement → here.
        this.battleCasualtyDeathRate = props.battleCasualtyDeathRate ?? 0.4;
        this._battleState = null;
        this._banditArmy = null;
        this._raidSummary = null;   // set when raid is applied without a battle (tribute/do-nothing)
        this._tributePaid = null;   // gold amount paid as tribute, if applicable
    }
    oldFire() {
        // Forget the reports of the last raid
        this._battleState = null;
        this._raidSummary = null;
        this._tributePaid = null;
        super.oldFire();
    }
    eventShouldFire_() { return successToTruthy(rollSuccess(0.3)); }
    getBonuses() { return []; }
    getEventChoices() {
        if (this.choiceApplied) return [];
        const settlement = this.settlements[0];
        const pop = settlement.populationSizeExternal.currentValue;
        const tributeCost = Math.round(pop * 0.8);
        return [
            new EventChoice({name: `Pay tribute (costs ${tributeCost} gold)`, effects: [
                new TemporaryLocalLegitimacyBonus({
                    name: "seen as weak for paying tribute", amount: -0.05,
                    duration: daysInYear * 4, timer: this.timer
                })
            ]}),
            new EventChoice({name: "Fight them off", effects: []}),
            new EventChoice({name: "Do nothing (they will raid)", effects: []})
        ];
    }
    applyChoice(eventChoice) {
        const settlement = this.settlements[0];
        if (eventChoice.name.startsWith("Pay tribute")) {
            const pop = settlement.populationSizeExternal.currentValue;
            const tributeCost = Math.round(pop * 0.8);
            Logger.info(`Bandit raid: tribute paid`, { cost: tributeCost, day: this.timer.currentValue });
            settlement.addToTreasury(-tributeCost, 'paid tribute to bandits');
            this._tributePaid = tributeCost;
            // Apply legitimacy malus via super
            super.applyChoice(eventChoice);
        } else if (eventChoice.name.startsWith("Fight them off")) {
            // Start battle — build armies and trigger battle UI
            this._banditArmy = buildBanditArmy(settlement);
            this._playerArmy = buildPlayerArmy(settlement);
            this._battleState = {
                playerArmy: this._playerArmy,
                enemyArmy: this._banditArmy,
                groundAdvantage: new Variable({ name: "Ground advantage", startingValue: 0, displayRound: 2,
                    description: 'Affects bow effectiveness and melee combat. Positive = your advantage, negative = enemy advantage. Range: −0.5 to +0.5.' }),
                phase: 'skirmish',
                round: 1,
                // log entries are { text: string, vars: {[key]: Variable} }
                // Render with renderLogEntry(entry) which replaces {key} tokens with VariableComponents
                log: [],
                playerBowCasualties: 0,
                enemyBowCasualties: 0,
                playerMeleeCasualties: 0,
                enemyMeleeCasualties: 0,
                startingEnemyStrength: this._banditArmy.totalStrength.currentValue,
                // Cumulative integer casualties for the end-of-battle report
                totalPlayerBowDead: 0,
                totalPlayerMeleeDead: 0,
            };
            this.choiceApplied = true;
            this.appliedChoice = eventChoice;
            // Don't unpause — battle continues
        } else {
            // Do nothing — apply raid
            const summary = this._applyRaid(settlement, false);
            this._raidSummary = summary;
            super.applyChoice(eventChoice);
        }
    }
    _applyRaid(settlement, playerFled) {
        // Steal all physical goods: what is kept in the storage building. So not research, labour time or armed soldiers.
        for (const rs of settlement.resourceStorages) {
            if (rs.resource.storageMultiplier) {
                rs.oneOffDemand(rs.amount.baseValue, 'bandit raid');
            }
        }
        // Destroy 1-3 random flammable buildings
        const flammable = settlement.getBuildings().filter(b => b.flammable && b.size.currentValue > 0);
        const numDestroyed = Math.min(flammable.length, 1 + Math.floor(Math.random() * 3));
        const buildingsDestroyed = [];
        for (let i = 0; i < numDestroyed; i++) {
            const idx = Math.floor(Math.random() * flammable.length);
            const building = flammable.splice(idx, 1)[0];
            const sizeChange = playerFled ? -Math.min(building.size.currentValue, 2) : -1;
            settlement.activateBonus(new SpecificBuildingChangeSizeBonus({ building: building.name, amount: sizeChange }));
            buildingsDestroyed.push(building.name);
        }
        // Civilian deaths
        const pop = settlement.populationSizeExternal.currentValue;
        const deathRate = playerFled ? (0.05 + 0.07 * Math.random()) * 1.5 : (0.05 + 0.03 * Math.random());
        const civilianDeaths = Math.round(pop * deathRate);
        if (civilianDeaths > 0) {
            settlement.activateBonus(new ChangePopulationBonus({ name: "bandit raid civilian deaths", amount: -civilianDeaths }));
        }
        // Aftermath penalties
        applyBattleAftermath(settlement, false, playerFled, civilianDeaths, this.timer);
        return { buildingsDestroyed, civilianDeaths };
    }
    /** Deals with the casualties and the bandits' raid, after which the battle UI shows a report */
    _endBattle(playerWon, playerFled=false) {
        const state = this._battleState;
        const settlement = this.settlements[0];
        const { totalPlayerBowDead: bowCasualties, totalPlayerMeleeDead: meleeCasualties } = state;
        const totalCasualties = bowCasualties + meleeCasualties;
        const totalDead = Math.round(totalCasualties * this.battleCasualtyDeathRate);
        const bowDead = Math.round(bowCasualties * this.battleCasualtyDeathRate);
        settlement.killSoldiers(MilitaryUnits.bowUnitNames, bowDead);
        settlement.killSoldiers(MilitaryUnits.meleeUnitNames, totalDead - bowDead);
        Object.assign(state, { ended: true, playerWon, playerFled, totalCasualties, totalDead, totalInjured: totalCasualties - totalDead });
        Logger.info(`Battle vs bandits ${playerWon ? 'won' : playerFled ? 'fled' : 'lost'}`, { round: state.round,
            playerStrength: state.playerArmy.totalStrength.currentValue, enemyStrength: state.enemyArmy.totalStrength.currentValue,
            totalCasualties, totalDead, totalInjured: state.totalInjured, day: this.timer.currentValue });
        if (playerWon) {
            applyBattleAftermath(settlement, true, false, 0, this.timer);
        } else {
            state.raidSummary = this._applyRaid(settlement, playerFled);
        }
    }
    /** The clock stays stopped until the player has closed the report */
    closeBattleReport() {
        this._battleState = null;
        this.timer.unforceStopTimer("Event: " + this.name);
    }
    // Called from BattleUI to advance battle state
    advanceBattle(choice) {
        if (!this._battleState || this._battleState.ended) return;
        const state = this._battleState;

        if (choice === 'skirmish') {
            resolveSkirmishRound(state);
            // Check if bandits auto-move in (no archers left)
            if (state.enemyArmy.bowCount === 0 && state.phase === 'skirmish') {
                state.phase = 'clash';
                state.log.push({ text: "With no archers left, the enemy charges!", vars: {} });
            }
        } else if (choice === 'move_in') {
            state.phase = 'clash';
            state.log.push({ text: "Your archers hold their fire as your infantry advances into the fray.", vars: {} });
            resolveMeleeRound(state, true); // first round penalty
        } else if (choice === 'clash') {
            resolveMeleeRound(state, false);
        } else if (choice === 'manoeuvre') {
            // Strategy check
            const playerStratChance = Math.min(0.85, Math.max(0.1, state.playerArmy.strategySkill.currentValue));
            const stratRoll = rollSuccess(playerStratChance);
            let groundDelta = 0;
            let flavour = '';
            if (stratRoll === majorSuccessText) {
                groundDelta = 0.25;
                flavour = "Your general executed a brilliant flanking move.";
            } else if (stratRoll === successText) {
                groundDelta = 0.15;
                flavour = "Your forces found a better position.";
            } else if (stratRoll === failureText) {
                groundDelta = -0.05;
                flavour = "The manoeuvre was disrupted.";
            } else {
                groundDelta = -0.15;
                flavour = "The manoeuvre backfired — your lines are exposed.";
            }
            state.groundAdvantage.setNewBaseValue(
                Math.max(-0.5, Math.min(0.5, state.groundAdvantage.currentValue + groundDelta)),
                `manoeuvre: ${stratRoll} (chance ${Math.round(playerStratChance * 100)}%)`
            );
            state.log.push({ text: flavour, vars: {} });
            // Store roll info for UI display (reuse lastSkirmishRoll slot)
            state.lastSkirmishRoll = {
                playerStratRoll: stratRoll,
                enemyStratRoll: null,
                playerStratChance,
                enemyStratChance: null,
                groundDelta,
                isManoeuvre: true
            };
            resolveMeleeRound(state, false);
        } else if (choice === 'flee') {
            this._endBattle(false, true);
            return;
        }

        // Check end conditions
        const playerTotal = state.playerArmy.totalStrength.currentValue;
        const enemyTotal = state.enemyArmy.totalStrength.currentValue;
        const enemyFled = enemyTotal <= state.startingEnemyStrength * 0.25;
        const maxRounds = 8;

        if (enemyTotal <= 0 || enemyFled) {
            this._endBattle(true);
            state.log.push({ text: enemyFled ? "⚔ The bandits flee! Victory!" : "⚔ The bandits are defeated! Victory!", vars: {} });
        } else if (playerTotal <= 0 || state.round > maxRounds) {
            this._endBattle(false);
            state.log.push({ text: playerTotal <= 0 ? "💀 Your forces are overwhelmed!" : "💀 The battle drags on — your forces are exhausted and retreat.", vars: {} });
        }
    }
}
