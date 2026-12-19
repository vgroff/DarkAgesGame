import {VariableModifier, multiplication, subtraction, division, makeTextFile, priority, roundTo, scaledAddition, UnaryModifier, scaledMultiplication, invLogit, min, max, Variable, castInt, addition, TrendingVariable, Cumulator} from '../UIUtils.js';
import { Logger } from '../logger.js';
import { roundNumber } from '../utils.js';
import {Storage, Farm, LumberjacksHut, Brewery, CharcoalKiln, Quarry, Housing, ResourceBuilding, Stonecutters, HuntingCabin, Apothecary, ConstructionSite, Library, Roads, IronMine, Toolmaker, Church, Tavern, CoalMine, Bowyer, WeaponMaker} from './building.js'
import { bankingOrder, ResourceAllocator, usePriority } from './allocation.js';
import { Resources, ResourceStorage } from './resource.js';
import { Army } from './army.js';
import { SumAggModifier } from '../variable/sumAgg.js';
import { getBasePopDemands, applyRationingModifiers } from './rationing.js';
import { createResearchTree } from './research.js';
import { ActiveBonuses, SettlementBonus } from './bonus.js';
import { Market } from './market.js';
import { seasonToTempFactor, coalNeedFactors } from '../seasons.js';
import { createSettlementEvents } from '../events';
import { getDefaultBuildings } from './default_buildings.js';
import { Character, copyCulture, copyReligion, getRandomCharacterName } from '../character.js';

const constant = value => new Variable({name: `${value}`, startingValue: value});

/** The buildings of a new settlement and their sizes, besides those of its terrain. Scenarios can change the sizes */
export const startingBuildings = [
    [Storage, 1], [Farm, 4], [Housing, 4], [HuntingCabin, 1], [CharcoalKiln, 2], [LumberjacksHut, 2], [ConstructionSite, 1], [Library, 1],
    [Tavern, 0], [Church, 0], [Toolmaker, 0], [Roads, 1], [Brewery, 0], [Apothecary, 0], [Quarry, 0],
    [Stonecutters, 0], [IronMine, 0], [CoalMine, 0], [Bowyer, 0], [WeaponMaker, 0],
];

/** Adds the workers lost of `from` (building -> workers) to `to` */
function addJobsLost(to, from) {
    from.forEach((count, building) => to.set(building, (to.get(building) || 0) + count));
}

export class Settlement {
    constructor(props) {
        this.name = props.name;
        // Flag: true if the settlement name has never been manually changed by the player.
        // Used by Character.changeCulture() to auto-rename when culture changes.
        this._nameIsDefault = props._nameIsDefault !== undefined ? props._nameIsDefault : true;
        this.autoManageUnemployed = false;
        this.hiresLeft = null; // Only used while adjustJobs() is running
        this.jobsLost = null; // Only used while adjustJobs() is running: the workers that each building lost, for the message
        this.jobsLostReport = null; // Only used while collectJobsLost() is running: { smaller, fewerPeople }, Maps of building -> workers
        this.peopleChangesHeld = false; // True while a building changes what it makes, see upgradeBuilding()
        this.gameClock = props.gameClock;
        this.handleRebellion = props.handleRebellion;

        this.addGameMessage = props.addGameMessage || null; // Optional callback: (message) => void
        this.logMessage = props.logMessage || (() => {}); // Only in the message log, without a pop-up
        if (!this.handleRebellion || !this.gameClock) {
            throw Error("Settlement needs gameClock and handleRebellion");
        }
        this.activeBonuses = new ActiveBonuses(this);
        // Keep the order of everything below: it decides in which order Variables notify each other, which changes the results
        this.setupPopulation(props.startingPopulation);
        this.setupBuildings();
        this.setupHappinessAndHealth();
        this.tradeFactor = new Variable({name:"trade factor", startingValue: 0, min: constant(0)});
        this.research = createResearchTree();
        this.popDemands = getBasePopDemands();
        this.terrain = props.terrain;
        this.adjustJobs();
        this.setupRations();
        this.stockFirstDay();
        this.setupPenalties();
        this.setupJobAssignment();
        this.setupLogFile();
        this.activateTerrain(props.terrain);
        this.health.forceResetTrend();
        this.happiness.forceResetTrend(); // Snap trending variables to their initial calculated values
        this.setupMarket();

        // Only player settlements get events — NPC settlements have no events for now
        // to avoid invisible forcePause events softlocking the game.
        this.settlementEvents = props.leader?.isPlayer ? createSettlementEvents(this, props.battleCasualtyDeathRate) : [];
        this.tempFactor = seasonToTempFactor(this.gameClock.translatedTime.season);

        this.army = new Army(this);
        this.armyStrength = this.army.strength;
        this.soldiers = this.army.soldiers;

        if (!props.leader) {
            throw Error("no leader");
        }
        this.setLeader(props.leader);

        this.adjustCoalDemand();
        this.gameClock.subscribe(() => {
            this.adjustCoalDemand();
        });
    }
    setupPopulation(startingPopulation) {
        this.populationSizeDecline = new Variable({owner:this, name:"population decline", startingValue: 0.00005,
            displayRound: 5,
            modifiers: []
        });
        this.populationSizeGrowth = new Variable({owner:this, name:"population growth", startingValue: 0.00035, //0.00015
            displayRound: 5,
            modifiers: []
        });
        this.immigrationFactor = new Variable({owner:this, name:"immigrationFactor", startingValue: 1.0,
            modifiers: []
        });
        this.populationSizeChange = new Variable({owner:this, name:"population rate of change", startingValue: 0,
            displayRound: 5,
            modifiers: [
                // (1 + growth - decline) * immigrationFactor: subtractions come before multiplications
                // so immigrationFactor scales the deaths too
                new VariableModifier({name: "everyone who is already here", startingValue: 1, type: addition}),
                new VariableModifier({variable: this.populationSizeGrowth, type: addition}),
                new VariableModifier({variable: this.immigrationFactor, type: multiplication}),
                new VariableModifier({variable: this.populationSizeDecline, type: subtraction}),
            ]
        });
        this.populationSizeInternal = new Cumulator({owner: this, name:`population_size_internal`, startingValue: startingPopulation + 0.65,
            modifiers: [
                new VariableModifier({variable: this.populationSizeChange, type: multiplication}),
                new VariableModifier({startingValue: 4, type: roundTo, customPriority: 99}),
            ],
            timer: this.gameClock,
            timerPriority: bankingOrder.population
        });
        this.populationSizeExternal = new Variable({owner:this, name:"population size", startingValue: 0,
            modifiers: [
                new VariableModifier({variable: this.populationSizeInternal, type:addition}),
                new UnaryModifier({type: castInt, customPriority: 10})
            ]
        });
    }
    setupBuildings() {
        this.otherBuildings = [];
        this.resourceBuildings = []; // Kept separately for jobsTaken
        const [[StorageType, storageSize], ...resourceBuildings] = startingBuildings;
        let storageBuilding = new StorageType({startingSize: storageSize});
        this.addBuilding(storageBuilding);
        this.storageSize = storageBuilding.size;
        const allocator = new ResourceAllocator(this.gameClock);
        this.resourceStorages = Object.entries(Resources).map(([resourceName, resource]) => {
            return new ResourceStorage({resource: resource, size: this.storageSize, startingAmount: 0, gameClock: this.gameClock, allocator})
        });
        this.totalJobs = new SumAggModifier(
            {
                name: "Total Jobs",
                aggregate: this,
                keys: [
                    ["resourceBuildings"],
                    ["totalJobs"],
                ],
                type: addition
            }
        ); 
        this.jobsTaken = new SumAggModifier(
            {
                name: "Jobs taken",
                aggregate: this,
                keys: [
                    ["resourceBuildings"],
                    ["filledJobs"],
                ],
                type: addition
            }
        ); 
        this.generalProductivity = new Variable({name: "general productivity", owner: this, startingValue: 1});
        this.generalProductivityModifier = new VariableModifier({variable: this.generalProductivity, type: multiplication});
        resourceBuildings.forEach(([BuildingType, startingSize]) => {
            this.addBuilding(new BuildingType({startingSize, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        });
        this.unemployed = new Variable({name: "Unemployed", startingValue: 0, modifiers: [
            new VariableModifier({variable: this.populationSizeExternal, type:addition}),
            new VariableModifier({variable: this.jobsTaken.variable, type:subtraction})
        ], visualAlerts:(variable) => variable.currentValue > 0 ? ['Try to give everyone a job'] : null});
    }
    setupHappinessAndHealth() {
        let baseHappiness = 0.05; // Neutral happiness boost (could change with difficulty)
        this.happiness = new TrendingVariable({name: "happiness", startingValue: baseHappiness, trendingRoundTo: 3, timer: this.gameClock, min: constant(0), trendingUpSpeed: 0.1, trendingDownSpeed: 0.2, smallestTrend: 0.009});
        this.health = new TrendingVariable({name: "health", timer: this.gameClock, trendingRoundTo: 3, startingValue: 1, trendingUpSpeed: 0.05, trendingDownSpeed: 0.2, smallestTrend: 0.009});
        this.unhealth = new Variable({name: "unhealth", startingValue: 1, min: constant(0), max: constant(1), modifiers: [
            new VariableModifier({variable: this.health, type: subtraction}),
            new VariableModifier({startingValue: 3, type: roundTo, customPriority: 99}),
        ]})
        this.populationSizeGrowth.addModifier(new VariableModifier({variable: this.health, type: scaledMultiplication, bias: 1.0, scale: 0.75, exponent:1.5}));
        this.populationSizeGrowth.addModifier(new VariableModifier({variable: this.health, type: scaledMultiplication, bias: 0.0, scale: 1, exponent:0.3}));
        let maxPopSizeDecline = 0.15; // 15% population death is as bad as it gets
        let healthOffset = 0.4;
        this.populationSizeDecline.addModifier(new VariableModifier({name: "Poor Health", variable: this.unhealth, type: scaledAddition, offset:healthOffset*0.66,  bias: 0.0, scale: 0.25*maxPopSizeDecline/(1-healthOffset), exponent:2}));
        this.populationSizeDecline.addModifier(new VariableModifier({name: "Catastrophic Health", variable: this.unhealth, type: scaledAddition, offset:healthOffset, bias: 0.0, scale: maxPopSizeDecline/(1-healthOffset), exponent:3}));
        let maxHealthProductivityPenalty = 0.65;
        this.generalProductivity.addModifier(new VariableModifier({type: multiplication, name: "health effect", startingValue: 0, modifiers: [
            new VariableModifier({variable: this.health, type: addition}),
            new VariableModifier({type: invLogit, customPriority: priority.exponentiation + 1, invLogitSpeed: 3.5, bias: 1 - maxHealthProductivityPenalty, scale: maxHealthProductivityPenalty,
                variable: new Variable({name: "health at which productivity is halfway down", startingValue: 0.2})}),
        ]}))
        let maxHappinessProductivityPenalty = 0.25;
        this.generalProductivity.addModifier(new VariableModifier({type: multiplication, name: "happiness effect", startingValue: 0, modifiers: [
            new VariableModifier({variable: this.happiness, type: addition}),
            new VariableModifier({type: invLogit, customPriority: priority.exponentiation + 1, invLogitSpeed: 4, bias: 1 - maxHappinessProductivityPenalty, scale: maxHappinessProductivityPenalty,
                variable: new Variable({name: "happiness at which productivity is halfway down", startingValue: 0.15})})
        ]}))
        this.generalProductivity.addModifier(new VariableModifier({type: roundTo, startingValue: 3, customPriority: 200}));
    }
    /** What the people use each day, and what that does to them */
    setupRations() {
        this.rationResources = [];
        this.rationsDemanded = [];
        this.rationsAchieved = [];
        this.idealRations = [];
        this.totalHousedInternal = new Variable({name: "Total housed", modifiers: []});
        const bestOf = {}; // Effects that don't stack, such as the kinds of tools: see applyRationingModifiers()
        for (const [, demand] of Object.entries(this.popDemands)) {
            let desiredRationProp = new Variable({name: `${demand.resource.name} ration (% of ideal)`, startingValue: 1, max: constant(1), min: constant(0)});
            let desiredRation = new Variable({name: `${demand.resource.name} ration`, startingValue: 0, min: constant(0), modifiers: [
                    new VariableModifier({variable: desiredRationProp, type: addition}),
                    new VariableModifier({variable: demand.idealAmount, type: multiplication}),
                    new VariableModifier({variable: this.populationSizeExternal, type: multiplication})
                ]
            });
            let resourceStorage = this.resourceStorages.find(resourceStorage => resourceStorage.resource === demand.resource);
            let actualRationProp = resourceStorage.addDemand('citizens', desiredRation, usePriority.citizens).proportion;
            let rationAchieved = new Variable({name: `Actual ${demand.resource.name} ration`, startingValue: 0, modifiers: [
                new VariableModifier({variable:desiredRationProp, type: addition}),
                new VariableModifier({variable: demand.idealAmount, type: multiplication}),
                new VariableModifier({variable:actualRationProp, type: multiplication})
            ]})
            if (demand.resource === Resources.mudHuts || demand.resource === Resources.woodenHuts || demand.resource === Resources.brickHouses) {
                let housed = new VariableModifier({type: addition, name: "housed", modifiers: [
                    new VariableModifier({type: addition, variable: actualRationProp}),
                    new VariableModifier({type: multiplication, variable: this.populationSizeInternal}),
                ]});
                this.totalHousedInternal.addModifier(housed);
            }
            if (!demand.alwaysFullRations) {
                this.rationsAchieved.push(rationAchieved);
                this.rationsDemanded.push(desiredRationProp);
                this.idealRations.push(demand.idealAmount);
                this.rationResources.push(demand.resource);
            }
            applyRationingModifiers(rationAchieved, demand, this.health, this.happiness, this.generalProductivity, this.tradeFactor, bestOf);
        }
    }
    /**
     * A new village has one day of food and coal, as much as everyone needs at a full ration. Without it, a ration that
     * is tried on day 1 and put back could leave it too hungry to work its way out (see knowledge.md).
     */
    stockFirstDay() {
        for (const { resource, idealAmount } of [this.popDemands.food, this.popDemands.coal]) {
            const storage = this.resourceStorages.find(storage => storage.resource === resource);
            storage.amount.setNewBaseValue(idealAmount.currentValue * this.populationSizeExternal.currentValue, [
                { text: `one day of ${resource.name} to start with: the full ration`, variable: idealAmount, textPriority: true },
                { text: 'for everyone', variable: this.populationSizeExternal, textPriority: true },
            ]);
        }
    }
    /** The effects of bad health on happiness, and of homelessness */
    setupPenalties() {
        this.happiness.addModifier(new VariableModifier({type: multiplication, variable: new Variable({name: "Penalty from health", startingValue: 0,
            modifiers: [
                new VariableModifier({startingValue: 0.1, type: addition}), // offset
                new VariableModifier({variable: this.health, type: addition}),
                new VariableModifier({startingValue: 1, type: min, customPriority: priority.addition+1}),
                new VariableModifier({startingValue: 0.4, exponent: 0.75, type: invLogit, invLogitSpeed: 2.5, customPriority: priority.addition+2})
            ]
        })}));
        this.homelessInternal = new Variable({name: "Homeless internal", min: constant(0), modifiers: [
            new VariableModifier({type: addition, variable: this.populationSizeInternal}),
            new VariableModifier({type: subtraction, variable: this.totalHousedInternal}),
        ]});
        this.homelessnessInternal = new Variable({name: "Homelessness internal", min: constant(0), modifiers: [
            new VariableModifier({type: addition, variable: this.homelessInternal}),
            new VariableModifier({type: division, variable: this.populationSizeInternal}),
        ]});
        this.homeless = new Variable({name: "Homeless", min: constant(0), modifiers: [
            new VariableModifier({type: addition, variable: this.homelessInternal}),
            new UnaryModifier({type: castInt, customPriority: priority.exponentiation + 1})
        ], visualAlerts:(variable) => variable.currentValue > 0 ? ['Try to give everyone a house (build more housing)'] : null});
        this.homelessness = new Variable({name: "Homelessness", min: constant(0), modifiers: [
            new VariableModifier({type: addition, variable: this.homeless}),
            new VariableModifier({type: division, variable: this.populationSizeInternal})
        ]});
        this.happiness.addModifier(new VariableModifier({variable: this.homelessness, type: scaledAddition, offset:0, bias: 0.0, scale: -0.75, exponent:1 }));
        // Multiplies health after its additions, so it also shrinks health bonuses from events and traits. Maybe intended; Vincent chose to keep it (2026-12-17)
        this.health.addModifier(new VariableModifier({variable: this.homelessness, type: scaledMultiplication, offset:0, bias: 1.0, scale: -0.35, exponent:1.5 }));

        this.populationSizeDecline.addModifier(new VariableModifier({name: "Homelessness", variable: this.homelessnessInternal, type: scaledAddition, offset:0,  bias: 0.0, scale: 0.05, exponent:1.2}));
    }
    /** Without auto-assignment, jobs are only changed if there are more workers than people */
    setupJobAssignment() {
        this.populationSizeExternal.subscribe(() => this.adjustJobsIfNeeded());
        this.totalJobs.subscribe(() => this.adjustJobsIfNeeded());
    }
    adjustJobsIfNeeded() {
        if (!this.peopleChangesHeld && (this.autoManageUnemployed || this.unemployed.currentValue < 0)) {
            this.adjustJobs();
        }
    }
    setupLogFile() {
        this.logHref = makeTextFile(Variable.logText);
        this.logTextLength = 0;
        if (Variable.logging) {
            this.gameClock.subscribe(() => { 
                let extraLength = Variable.logText.length - this.logTextLength;
                Variable.logText += `\n\nNew turn here ${this.gameClock.currentValue}, lines today: ${extraLength / 1000}\n`;
                this.logTextLength = Variable.logText.length;
                this.logHref = makeTextFile(Variable.logText);
            });
        }
    }
    setupMarket() {
        this.idealPrices = {};
        this.localPriceModifiers = {};
        getDefaultBuildings().forEach(building => {
            this.idealPrices[building.outputResource.name] = building.getIdealisedPrice(this.localPriceModifiers)
        });
        this.bankrupt = new Variable({name: 'bankruptcy of the faction (binary)', startingValue: 0}); // setLeader() connects it to the faction
        this.shareOfPurchasesPaid = new Variable({name: 'part of the purchases that the gold of the faction can pay', startingValue: 0}); // setLeader() connects it to the faction
        this.market = new Market({population: this.populationSizeExternal, idealPrices: this.idealPrices, resourceStorages: this.resourceStorages, tradeFactor: this.tradeFactor, bankrupt: this.bankrupt,
            shareOfPurchasesPaid: this.shareOfPurchasesPaid});
    }
    addBuilding(building) {
        if (this.getBuildingById(building.id)) {
            throw Error(`${this.name} already has a building with the id ${building.id}`);
        }
        if (building instanceof ResourceBuilding) {
            this.resourceBuildings.push(building);
            building.productivity.addModifier(this.generalProductivityModifier);
            this.totalJobs.resubscribeToVariables();
            this.jobsTaken.resubscribeToVariables();
        } else {
            this.otherBuildings.push(building);
        }
    }
    setLeader(leader) {
        if (this.leader) {
            this.removeLeader()
        }
        this.leader = leader;
        this.followFaction();
        this.army.setLeader(leader);
        this.localLegitimacy = new Variable({name: "Local legitimacy", startingValue: 0, modifiers: [
            new VariableModifier({variable: this.leader.legitimacy, type: addition})
        ]});
        let diplomacySupport = new Variable({name: "Leader Diplomacy effect", startingValue:0, modifiers: [
            new VariableModifier({variable: this.leader.diplomacy, type: scaledAddition,
                offset:0,  bias: 0.0, scale: 0.1
            })
        ]});
        this.support = new Variable({startingValue: -1, name: "popular support", modifiers: [
            new VariableModifier({variable: this.happiness, type: addition}),
            new VariableModifier({variable: this.localLegitimacy, type: addition}),
            new VariableModifier({variable: diplomacySupport, type: addition})
        ]});
        // Negative support is rebellion support, which adds to the total. Positive support takes away from the total
        // at the same rate (question 29), and only the total stays at 0 or more. The rise and the fall are two lines,
        // so that culture traits like "incessant infighting" multiply only the rise (question 76)
        this.rebellionSupport = new Variable({startingValue: 0, name: "rebellion support", modifiers: [
            new VariableModifier({variable: this.support, type: addition}),
            new VariableModifier({name: "negation", startingValue: -1, type: multiplication}),
            new VariableModifier({name: "only while support is negative", startingValue: 0, type: max, customPriority: 10})
        ]});
        this.rebellionDecay = new Variable({startingValue: 0, name: "rebellion decay", modifiers: [
            new VariableModifier({variable: this.support, type: addition}),
            new VariableModifier({name: "negation", startingValue: -1, type: multiplication}),
            new VariableModifier({name: "only while support is positive", startingValue: 0, type: min, customPriority: 10})
        ]});
        let zero = new Variable({startingValue: 0});
        this.totalRebellionSupport = new Cumulator({startingValue: 0, name: "total rebellion support",
            min: zero, modifiers: [
            new VariableModifier({variable: this.rebellionSupport, type: addition}),
            new VariableModifier({variable: this.rebellionDecay, type: addition})
        ], timer: this.gameClock, visualAlerts:(variable) => variable.currentValue > 0.3
            ? [`Rebellion risk: ${Math.round(variable.currentValue * 100)}% — improve happiness or legitimacy`]
            : null});
        this.totalRebellionSupport.subscribe(() => {
            if (this.totalRebellionSupport.valueAtTurnStart >= 1) {
                this.rebel();
            }
        });
        // addSettlement must come AFTER rebellionSupport is created, so that cultural/religious
        // trait bonuses targeting rebellionSupport (a settlement variable) are applied to the
        // correct (newly created) Variable instance.
        this.leader.addSettlement(this);
    }
    /**
     * Its market stops buying while the faction of its leader is bankrupt, and buys only what the faction's gold can pay.
     * Called again when the leader changes faction
     */
    followFaction() {
        this.bankrupt.setModifiers([new VariableModifier({variable: this.leader.faction.bankrupt, type: addition})]);
        this.shareOfPurchasesPaid.setModifiers([new VariableModifier({variable: this.leader.faction.shareOfPurchasesPaid, type: addition})]);
    }
    /** One-off income or cost, for the faction that this settlement belongs to */
    addToTreasury(amount, reason) {
        this.leader.faction.addToTreasury(amount, reason);
    }
    rebel() {
        if (this.rebellionOngoing) {
            return;
        }
        this.rebellionOngoing = true;
        const oldLeaderName = this.leader ? this.leader.name : 'unknown';
        const wasPlayer = this.leader ? this.leader.isPlayer : false;
        // What it reached: the new leader starts again from 0, so afterwards the screen can't show it any more
        const rebellionSupport = this.totalRebellionSupport ? this.totalRebellionSupport.valueAtTurnStart : 0; // That makes it rebel
        Logger.warn(`Rebellion in ${this.name}`, {
            settlement: this.name,
            oldLeader: oldLeaderName,
            isPlayer: wasPlayer,
            rebellionSupport: this.totalRebellionSupport?.currentValue,
            day: this.gameClock?.currentValue,
        });
        const newLeaderCulture = copyCulture(this.leader);
        const newLeaderReligion = copyReligion(this.leader);
        const newLeaderName = getRandomCharacterName(newLeaderCulture);
        let newLeader = new Character({name: newLeaderName, culture: newLeaderCulture, religion: newLeaderReligion, gameClock: this.gameClock});
        let oldLeader = this.leader;
        newLeader.faction.copyResearchOf(oldLeader.faction); // So the bonuses of this settlement stay as they are
        this.setLeader(newLeader);
        // The rebels take half of the gold, but none of the debt
        const goldTaken = Math.max(0, oldLeader.faction.treasury.baseValue) / 2;
        oldLeader.faction.addToTreasury(-goldTaken, `taken by the rebels of ${this.name}`);
        this.addToTreasury(goldTaken, `taken from ${oldLeader.name}`);
        if (oldLeader.isPlayer) {
            this.handleRebellion(this, goldTaken, rebellionSupport);
        }
        this.rebellionOngoing = false;
    }
    removeLeader() { // This should never really get called other than by setLeader I guess?
        this.leader.removeSettlement(this);
        this.leader = null;
        this.support = new Variable({startingValue: 0, name: "popular support"})
    }
    adjustCoalDemand() {
        const { season } = this.gameClock.translatedTime;
        let tempFactor = seasonToTempFactor(season);
        if (tempFactor !== this.tempFactor) {
            const factor = coalNeedFactors[season];
            this.popDemands.coal.idealAmount.setNewBaseValue(factor.currentValue, [{ text: 'determined by season', variable: factor, textPriority: true }]);
            this.tempFactor = tempFactor;
        }
    }
    addWorkersToBuilding(building, amount) {
        if (amount > 0 && amount > this.unemployed.currentValue && this.unemployed.currentValue >= 0) {
            amount = this.unemployed.currentValue;
        }
        building.setNewFilledJobs(building.filledJobs.currentValue + amount);
    }
    calculateBuildingJobPriority(building, i) {
        let priority = 0;
        priority += -i / 20; // Prefer buildings lower down in the array
        if (building.totalJobs.currentValue) {
            priority += building.filledJobs.currentValue / (building.totalJobs.currentValue); // Prefer buildings with a lot of people already
        }
        let resourceStorage = this.resourceStorages.find((demand) => demand.resource === building.outputResource);
        if (resourceStorage.resource.storageSizeMultiplier) {
            priority -= 0.2*resourceStorage.amount.currentValue / resourceStorage.resource.storageSizeMultiplier;
        } else {
            priority -= resourceStorage.amount.currentValue / this.populationSizeExternal.currentValue;
        }
        let ration = Object.entries(this.popDemands).find(([key, demand]) => demand.resource === building.outputResource);
        priority += ration ? 0.3 : 0;
        priority *= ration ? priority > 0 ? 1.5 : 0.66 : 1;
        let propDemandsSatisfied = building.minPropDemandSatisfied.currentValue;
        priority *= propDemandsSatisfied ? 0.1 : 1;
        return {
            building,
            priority
        }
    }
    /**
     * Gives the unemployed a job, or takes jobs away if there are more workers than people. That happens when people die
     * (battles, wolves, fires, pestilence, raids, bad health...): the unemployed go first, as only then are there more
     * workers than people, and then every job in proportion (question 62)
     */
    adjustJobs() {
        if (this.unemployed.currentValue === 0) {
            return
        }
        // Near starvation, hiring someone can cost a life and firing them can save one, which would go on forever. So there is
        // a limit on hiring, far above what is normally needed. Firing has none, so there are never more workers than people.
        // A change of the population calls this again while it is still running, and then both share the limit.
        const isOutermostCall = this.hiresLeft === null;
        if (isOutermostCall) {
            this.hiresLeft = 100 + 2*Math.abs(this.unemployed.currentValue);
            this.jobsLost = new Map();
        }
        let jobsLost = null;
        try {
            // Counted here, rather than read from `unemployed`, which can lag behind when that goes on over and over
            while (this.countUnemployed() < 0 || (this.countUnemployed() > 0 && this.hiresLeft > 0)) {
                if (this.countUnemployed() < 0) {
                    if (!this.removeWorkersInProportion()) {
                        break;
                    }
                    continue;
                }
                this.hiresLeft -= 1;
                if (!this.adjustOneJob(1)) {
                    break;
                }
            }
        } finally {
            if (isOutermostCall) {
                this.hiresLeft = null;
                jobsLost = this.jobsLost;
                this.jobsLost = null;
            }
        }
        if (jobsLost) {
            this.collectJobsLost(() => addJobsLost(this.jobsLostReport.fewerPeople, jobsLost));
        }
    }
    /**
     * Runs fn, and then writes one line in the message log with all the jobs lost meanwhile: in buildings that got smaller
     * (a fire), and as there were fewer people than workers (the dead of the same fire). Returns what fn returns.
     */
    collectJobsLost(fn) {
        if (this.jobsLostReport) {
            return fn();
        }
        this.jobsLostReport = { smaller: new Map(), fewerPeople: new Map() };
        try {
            return fn();
        } finally {
            const report = this.jobsLostReport;
            this.jobsLostReport = null;
            this.reportJobsLost(report);
        }
    }
    /** Workers who lost their job because the building got smaller, e.g. in a fire */
    recordJobsLostAsSmaller(building, count) {
        this.collectJobsLost(() => addJobsLost(this.jobsLostReport.smaller, new Map([[building, count]])));
    }
    /**
     * With more workers than people, every building loses workers in proportion to how many it has. Each loses the whole
     * part of its share, and the largest remainders one more (the first in the list of buildings, if they are equal).
     * Returns whether anyone lost their job.
     *
     * It counts the workers itself rather than reading `unemployed`: near starvation, hiring someone can cost a life and
     * firing them save one, over and over within one change (see adjustJobs()), until `unemployed` lags behind
     */
    removeWorkersInProportion() {
        const working = this.resourceBuildings.filter(building => building.filledJobs.currentValue > 0);
        const workers = working.reduce((sum, building) => sum + building.filledJobs.currentValue, 0);
        const tooManyNow = () => Math.ceil(-this.countUnemployed());
        const tooMany = Math.min(tooManyNow(), workers);
        if (tooMany <= 0) {
            return false;
        }
        const shares = working.map((building, i) => {
            const exact = tooMany * building.filledJobs.currentValue / workers;
            return { building, i, count: Math.floor(exact), remainder: exact - Math.floor(exact) };
        });
        let left = tooMany - shares.reduce((sum, { count }) => sum + count, 0);
        [...shares].sort((a, b) => b.remainder - a.remainder || a.i - b.i).forEach(share => {
            if (left > 0) {
                share.count += 1;
                left -= 1;
            }
        });
        let removed = false;
        for (const { building, count } of shares) {
            // Taking workers away can change the population again (through what they make), and that can already have
            // taken workers away in the meantime
            const amount = Math.min(count, building.filledJobs.currentValue, tooManyNow());
            if (amount <= 0) {
                continue;
            }
            building.setNewFilledJobs(building.filledJobs.currentValue - amount);
            if (this.jobsLost) {
                this.jobsLost.set(building, (this.jobsLost.get(building) || 0) + amount);
            }
            removed = true;
        }
        return removed;
    }
    /** The same as `unemployed`, but counted now */
    countUnemployed() {
        return this.populationSizeExternal.currentValue - this.resourceBuildings.reduce((sum, building) => sum + building.filledJobs.currentValue, 0);
    }
    /** A line in the message log: which buildings lost workers, as they got smaller or as there were more workers than people */
    reportJobsLost({ smaller, fewerPeople }) {
        const lost = map => [...map].filter(([, count]) => count > 0);
        const count = map => lost(map).reduce((sum, [, workers]) => sum + workers, 0);
        const list = map => lost(map).map(([building, workers]) => `${workers} at the ${building.displayName}`).join(", ");
        const total = count(smaller) + count(fewerPeople);
        if (total === 0) {
            return;
        }
        const workers = `${total} ${total === 1 ? "worker" : "workers"}`;
        if (count(smaller) === 0) {
            this.logMessage(`${this.name} has fewer people than workers, so ${workers} lost their jobs: ${list(fewerPeople)}.`);
            return;
        }
        const parts = [
            `${list(smaller)}, as ${lost(smaller).length === 1 ? "it" : "they"} got smaller`,
            ...(count(fewerPeople) > 0 ? [`${list(fewerPeople)}, as there are fewer people than workers`] : []),
        ];
        this.logMessage(`${workers} of ${this.name} lost their jobs: ${parts.join("; ")}.`);
    }
    /** Hires (direction 1) or fires (-1) someone where that has the highest priority. Returns whether that was possible. adjustJobs() only hires with it */
    adjustOneJob(direction) {
        const unemployed = this.countUnemployed(); // Counted, as `unemployed` can lag behind, and then this hired someone in every building
        const priorities = this.resourceBuildings.map((building, i) => this.calculateBuildingJobPriority(building, i));
        priorities.sort((a, b) => direction*(b.priority - a.priority));
        for (const { building } of priorities) {
            if (building.emptyJobs.currentValue >= direction && building.filledJobs.currentValue >= -direction) {
                const alertsBefore = building.alerts.length;
                this.addWorkersToBuilding(building, direction);
                if (alertsBefore < building.alerts.length) {
                    this.addWorkersToBuilding(building, -direction);
                } else if (this.countUnemployed() !== unemployed) {
                    return true;
                }
            }
        }
        return false;
    }
    addToDesiredRation(ration, amount) {
        // Rounded to the smallest step (0.01), as steps of 0.1 add up to 0.9999999999999999 instead of a full ration
        ration.setNewBaseValue(roundNumber(ration.currentValue + amount, 2), "user set new ration", 0);
    }
    addToBuildingSize(building, direction) {
        if (direction === 1) {
            building.build(this.resourceStorages);
        } else if (direction === -1 ) {
            building.demolish();
        } else {
            throw Error("dont know what do");
        }
        this.adjustJobsIfNeeded(); // For auto-assign: people who lost their job. They do so only after the jobs are gone, so the subscriptions are too early
    }
    upgradeBuilding(building, direction) {
        if (direction !== 1 && direction !== -1) {
            throw Error("dont know what do");
        }
        // A building that makes something else stops making the old goods a moment before it makes the new ones. Without
        // homes for that moment the population drops, which would send workers away and disarm soldiers for good. So
        // those only react to the population once the change is done.
        this.peopleChangesHeld = true;
        try {
            direction === 1 ? building.upgrade(this.resourceStorages) : building.downgrade(this.resourceStorages);
        } finally {
            this.peopleChangesHeld = false;
        }
        this.adjustJobsIfNeeded();
        this.army.disarmSurplus();
    }
    activateTerrain(terrain) {
        for (const bonus of terrain.bonuses) {
            this.activateBonus(bonus);
        }
    }
    activateBonus(bonus) {
        if (!(bonus instanceof SettlementBonus)) {
            throw Error("not a settlement bonus");
        }
        this.activeBonuses.activate(bonus);
    }
    deactivateBonus(bonus) {
        this.activeBonuses.deactivate(bonus);
    }
    addLocalPriceModifier(resource, modifier) {
        if (!(modifier instanceof VariableModifier)) {
            throw Error("should be a variable modifier")
        }
        if (!(resource.name in this.localPriceModifiers)) {
            this.localPriceModifiers[resource.name] = new Variable({name: `local price factor of ${resource.name}`, startingValue: 1})
        }
        this.localPriceModifiers[resource.name].addModifier(modifier)
        this.recalculatePrices();
    }
    removeLocalPriceModifier(resource, modifier) {
        if (!(modifier instanceof VariableModifier)) {
            throw Error("should be a variable")
        }
        this.localPriceModifiers[resource.name].removeModifier(modifier)
        this.recalculatePrices();
    }
    recalculatePrices() {
        const priceFactors = {};
        getDefaultBuildings().forEach(building => {
            this.idealPrices[building.outputResource.name] = building.getIdealisedPrice(this.localPriceModifiers);
            priceFactors[building.outputResource.name] = building.getLocalPriceFactors(this.localPriceModifiers)
                .filter(factor => factor.currentValue !== 1);
        })
        this.market.setNewIdealPrices(this.idealPrices, priceFactors);
    }
    getBuildings() {
        return this.otherBuildings.concat(this.resourceBuildings);
    }
    /** The first building of this kind. A settlement can have two of a kind (the Mountains add a coal mine), see getBuildingById() */
    getBuildingByName(name) {
        for (const building of this.resourceBuildings) {
            if (building.name === name) {
                return building;
            }
        }
        for (const building of this.otherBuildings) {
            if (building.name === name) {
                return building;
            }
        }
        return null;
    }
    /** One building. Its id is its name, unless it is a second one of its kind */
    getBuildingById(id) {
        return this.getBuildings().find(building => building.id === id) || null;
    }

    // The army, see army.js
    get armyStrengthStrategyModifier() {
        return this.army.strategyModifier;
    }
    armSoldiers(unitResource, count) {
        return this.army.arm(unitResource, count);
    }
    disarmSoldiers(unitResource, count) {
        return this.army.disarm(unitResource, count);
    }
    killSoldiers(unitNames, count) {
        return this.army.kill(unitNames, count);
    }
}
