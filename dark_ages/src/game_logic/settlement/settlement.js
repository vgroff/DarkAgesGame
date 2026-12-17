import {VariableModifier, multiplication, subtraction, division, makeTextFile, priority, roundTo, scaledAddition, UnaryModifier, scaledMultiplication, invLogit, min, Variable, castInt, addition, TrendingVariable, Cumulator} from '../UIUtils.js';
import { Logger } from '../logger.js';
import {Storage, Farm, LumberjacksHut, Brewery, CharcoalKiln, Quarry, Housing, ResourceBuilding, Stonecutters, HuntingCabin, Apothecary, ConstructionSite, Library, Roads, IronMine, Toolmaker, Church, Tavern, CoalMine, Bowyer, WeaponMaker} from './building.js'
import { Resources, ResourceStorage } from './resource.js';
import { MilitaryUnits } from './military.js';
import { SumAggModifier } from '../variable/sumAgg.js';
import { getBasePopDemands, applyRationingModifiers } from './rationing.js';
import { createResearchTree } from './research.js';
import { ActiveBonuses, SettlementBonus } from './bonus.js';
import { Market } from './market.js';
import { seasonToTempFactor } from '../seasons.js';
import { CourtIntrigue, CropBlight, Fire, LocalMiracle, MineShaftCollapse, Pestilence, WolfAttack, WarmSpell, MerchantBoom, HuntingGameSurplus, DryHuntingLands, Blizzard, RatsInStorage, NomadsArrive, BanditRaid } from '../events.js';
import { getDefaultBuildings } from './default_buildings.js';
import { Character, copyCulture, copyReligion, getRandomCharacterName } from '../character.js';


export class Settlement {
    constructor(props) {
        this.name = props.name;
        // Flag: true if the settlement name has never been manually changed by the player.
        // Used by Character.changeCulture() to auto-rename when culture changes.
        this._nameIsDefault = props._nameIsDefault !== undefined ? props._nameIsDefault : true;
        this.autoManageUnemployed = false;
        this.gameClock = props.gameClock;
        this.handleRebellion = props.handleRebellion;

        this.addGameMessage = props.addGameMessage || null; // Optional callback: (message) => void
        if (!this.handleRebellion || !this.gameClock) {
            throw Error("Settlement needs gameClock and handleRebellion");
        }
        this.activeBonuses = new ActiveBonuses(this);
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
                // Formula: immigrationFactor * (1 + growth) - decline
                // immigrationFactor scales inflow (baseline + births) but not deaths
                new VariableModifier({startingValue: 1, type: addition}),
                new VariableModifier({variable: this.populationSizeGrowth, type: addition}),
                new VariableModifier({variable: this.immigrationFactor, type: multiplication}),
                new VariableModifier({variable: this.populationSizeDecline, type: subtraction}),
            ]
        });
        this.populationSizeInternal = new Cumulator({owner: this, name:`population_size_internal`, startingValue: props.startingPopulation + 0.65,
            modifiers: [
                new VariableModifier({variable: this.populationSizeChange, type: multiplication}),
                new VariableModifier({startingValue: 4, type: roundTo, customPriority: 99}),
            ],
            timer: this.gameClock
        });
        this.populationSizeExternal = new Variable({owner:this, name:"population size", startingValue: 0,
            modifiers: [
                new VariableModifier({variable: this.populationSizeInternal, type:addition}),
                new UnaryModifier({type: castInt, customPriority: 10})
            ]
        }); 
        this.otherBuildings = [];
        let storageBuilding = new Storage({startingSize: 1});
        this.addBuilding(storageBuilding);
        this.storageSize = storageBuilding.size;
        this.resourceStorages = Object.entries(Resources).map(([resourceName, resource]) => {
            return new ResourceStorage({resource: resource, size: this.storageSize, startingAmount: 0, gameClock: this.gameClock})
        });
        this.resourceBuildings = [] // Keep resource buildings separate for jobsTaken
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
        this.addBuilding(new Farm({startingSize: 4, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new Housing({startingSize: 4, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new HuntingCabin({startingSize: 1, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new CharcoalKiln({startingSize: 2, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new LumberjacksHut({startingSize: 2, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new ConstructionSite({startingSize: 1, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new Library({startingSize: 1, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new Tavern({startingSize: 0, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new Church({startingSize: 0, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new Toolmaker({startingSize: 0, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new Roads({startingSize: 1, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new Brewery({startingSize: 0, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new Apothecary({startingSize: 0, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new Quarry({startingSize: 0, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new Stonecutters({startingSize: 0, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new IronMine({startingSize: 0, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new CoalMine({startingSize: 0, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new Bowyer({startingSize: 0, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.addBuilding(new WeaponMaker({startingSize: 0, productivityModifiers: [], resourceStorages: this.resourceStorages}));
        this.unemployed = new Variable({name: "Unemployed", startingValue: 0, modifiers: [
            new VariableModifier({variable: this.populationSizeExternal, type:addition}),
            new VariableModifier({variable: this.jobsTaken.variable, type:subtraction})
        ], visualAlerts:(variable) => variable.currentValue > 0 ? ['Try to give everyone a job'] : null});
        let baseHappiness = 0.05; // Neutral happiness boost (could change with difficulty)
        let zero = new Variable({name: "zero", startingValue: 0});
        let one = new Variable({name: "one", startingValue: 1});
        this.happiness = new TrendingVariable({name: "happiness", startingValue: baseHappiness, trendingRoundTo: 3, timer: this.gameClock, min: zero, trendingUpSpeed: 0.1, trendingDownSpeed: 0.2, smallestTrend: 0.009});
        this.health = new TrendingVariable({name: "health", timer: this.gameClock, trendingRoundTo: 3, startingValue: 1, trendingUpSpeed: 0.05, trendingDownSpeed: 0.2, smallestTrend: 0.009});
        this.unhealth = new Variable({name: "unhealth", startingValue: 1, min: zero, max: one, modifiers: [
            new VariableModifier({variable: this.health, type: subtraction}),
            new VariableModifier({startingValue: 3, type: roundTo, customPriority: 99}),
        ]})
        this.populationSizeGrowth.addModifier(new VariableModifier({variable: this.health, type: scaledMultiplication, priority: addition, bias: 1.0, scale: 0.75, exponent:1.5}));
        this.populationSizeGrowth.addModifier(new VariableModifier({variable: this.health, type: scaledMultiplication, priority: addition, bias: 0.0, scale: 1, exponent:0.3}));
        let maxPopSizeDecline = 0.15; // 15% population death is as bad as it gets
        let healthOffset = 0.4;
        this.populationSizeDecline.addModifier(new VariableModifier({name: "Poor Health", variable: this.unhealth, type: scaledAddition, priority: addition, offset:healthOffset*0.66,  bias: 0.0, scale: 0.25*maxPopSizeDecline/(1-healthOffset), exponent:2}));
        this.populationSizeDecline.addModifier(new VariableModifier({name: "Catastrophic Health", variable: this.unhealth, type: scaledAddition, priority: addition, offset:healthOffset, bias: 0.0, scale: maxPopSizeDecline/(1-healthOffset), exponent:3}));
        let maxHealthProductivityPenalty = 0.65;
        this.generalProductivity.addModifier(new VariableModifier({type: multiplication, name: "health effect", startingValue: 0, modifiers: [
            new VariableModifier({variable: this.health, type: addition}),
            new VariableModifier({type: invLogit, customPriority: priority.exponentiation + 1, invLogitSpeed: 3.5, bias: 1 - maxHealthProductivityPenalty, scale: maxHealthProductivityPenalty, startingValue: 0.2}),
        ]}))
        let maxHappinessProductivityPenalty = 0.25;
        this.generalProductivity.addModifier(new VariableModifier({type: multiplication, name: "happiness effect", startingValue: 0, modifiers: [
            new VariableModifier({variable: this.happiness, type: addition}),
            new VariableModifier({type: invLogit, customPriority: priority.exponentiation + 1, invLogitSpeed: 4, bias: 1 - maxHappinessProductivityPenalty, scale: maxHappinessProductivityPenalty, startingValue: 0.15})
        ]}))
        this.generalProductivity.addModifier(new VariableModifier({type: roundTo, startingValue: 3, customPriority: 200}));
        this.tradeFactor = new Variable({name:"trade factor", startingValue: 0, min: zero});
        this.research = createResearchTree();
        this.popDemands = getBasePopDemands();
        this.terrain = props.terrain;
        this.populateBuildings();
        this.rationResources = [];
        this.rationsDemanded = [];
        this.rationsAchieved = [];
        this.idealRations = [];
        this.totalHousedInternal = new Variable({name: "Total housed", modifiers: []});
        for (const [, demand] of Object.entries(this.popDemands)) {
            let desiredRationProp = new Variable({name: `${demand.resource.name} ration (% of ideal)`, startingValue: 1, max: one, min: zero});
            let desiredRation = new Variable({name: `${demand.resource.name} ration`, startingValue: 0, min: zero, modifiers: [
                    new VariableModifier({variable: desiredRationProp, type: addition}),
                    new VariableModifier({variable: demand.idealAmount, type: multiplication}),
                    new VariableModifier({variable: this.populationSizeExternal, type: multiplication})
                ]
            });
            let idealProportion = new Variable({name: `ideal ${demand.resource.name} proportion`, startingValue: 1});
            let actualProportion = new Variable({name: `${demand.resource.name} proportion`, startingValue: 1});
            let resourceStorage = this.resourceStorages.find(resourceStorage => resourceStorage.resource === demand.resource);
            let actualRationProp = resourceStorage.addDemand(`${demand.resource.name} ration`, desiredRation, idealProportion, actualProportion, 2).actualDesiredPropFulfilled; // 2 because citizens go after businesses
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
            applyRationingModifiers(rationAchieved, demand, this.health, this.happiness, this.generalProductivity, this.tradeFactor);
        }
        this.happiness.addModifier(new VariableModifier({type: multiplication, variable: new Variable({name: "Penalty from health", startingValue: 0,
            modifiers: [
                new VariableModifier({startingValue: 0.1, type: addition}), // offset
                new VariableModifier({variable: this.health, type: addition}),
                new VariableModifier({startingValue: 1, type: min, customPriority: priority.addition+1}),
                new VariableModifier({startingValue: 0.4, exponent: 0.75, type: invLogit, invLogitSpeed: 2.5, customPriority: priority.addition+2})
            ]
        })}));
        this.homelessInternal = new Variable({name: "Homeless internal", min: zero, modifiers: [
            new VariableModifier({type: addition, variable: this.populationSizeInternal}),
            new VariableModifier({type: subtraction, variable: this.totalHousedInternal}),
        ]});
        this.homelessnessInternal = new Variable({name: "Homelessness internal", min: zero, modifiers: [
            new VariableModifier({type: addition, variable: this.homelessInternal}),
            new VariableModifier({type: division, variable: this.populationSizeInternal}),
        ]});
        this.homeless = new Variable({name: "Homeless", min: zero, modifiers: [
            new VariableModifier({type: addition, variable: this.homelessInternal}),
            new UnaryModifier({type: castInt, customPriority: priority.exponentiation + 1})
        ], visualAlerts:(variable) => variable.currentValue > 0 ? ['Try to give everyone a house (build more housing)'] : null});
        this.homelessness = new Variable({name: "Homelessness", min: zero, modifiers: [
            new VariableModifier({type: addition, variable: this.homeless}),
            new VariableModifier({type: division, variable: this.populationSizeInternal})
        ]});
        this.happiness.addModifier(new VariableModifier({variable: this.homelessness, type: scaledAddition, priority: addition, offset:0, bias: 0.0, scale: -0.75, exponent:1 }));
        this.health.addModifier(new VariableModifier({variable: this.homelessness, type: scaledMultiplication, priority: addition, offset:0, bias: 1.0, scale: -0.35, exponent:1.5 }));

        this.populationSizeDecline.addModifier(new VariableModifier({name: "Homelessness", variable: this.homelessnessInternal, type: scaledAddition, priority: addition, offset:0,  bias: 0.0, scale: 0.05, exponent:1.2}));
        Variable.logText += "\n\nSetting jobs here";
        this.populationSizeExternal.subscribe(() => {
            if (this.autoManageUnemployed || this.unemployed.currentValue < 0) {
                Variable.logText += `\nSetting jobs here ${this.gameClock.currentValue}`;
                this.adjustJobs();
            }
        });
        this.totalJobs.subscribe(() => {
            if (this.autoManageUnemployed || this.unemployed.currentValue < 0) {
                Variable.logText += `\nSetting jobs here ${this.gameClock.currentValue}`;
                this.adjustJobs();
            }
        });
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
        this.activateTerrain(props.terrain);
        this.health.forceResetTrend();
        this.happiness.forceResetTrend(); // Snap trending variables to their initial calculated values

        this.idealPrices = {};
        this.localPriceModifiers = {};
        getDefaultBuildings().forEach(building => {
            this.idealPrices[building.outputResource.name] = building.getIdealisedPrice(this.localPriceModifiers)
        });
        this.bankrupt = new Variable({name: 'bankruptcy of the faction (binary)', startingValue: 0}); // setLeader() connects it to the faction
        this.market = new Market({population: this.populationSizeExternal, idealPrices: this.idealPrices, resourceStorages: this.resourceStorages, tradeFactor: this.tradeFactor, bankrupt: this.bankrupt});

        // Only player settlements get events — NPC settlements have no events for now
        // to avoid invisible forcePause events softlocking the game.
        this.settlementEvents = props.leader?.isPlayer ? [
            new CropBlight({settlements: [this], timer: this.gameClock}),
            new LocalMiracle({settlements: [this], timer: this.gameClock}),
            new MineShaftCollapse({settlements: [this], timer: this.gameClock}),
            new Fire({settlements: [this], timer: this.gameClock}),
            new Pestilence({settlements: [this], timer: this.gameClock}),
            new WolfAttack({settlements:[this], timer: this.gameClock}),
            new CourtIntrigue({settlements: [this], timer: this.gameClock}),
            new WarmSpell({settlements: [this], timer: this.gameClock}),
            new MerchantBoom({settlements: [this], timer: this.gameClock}),
            new HuntingGameSurplus({settlements: [this], timer: this.gameClock}),
            new DryHuntingLands({settlements: [this], timer: this.gameClock}),
            new Blizzard({settlements: [this], timer: this.gameClock}),
            new RatsInStorage({settlements: [this], timer: this.gameClock}),
            new NomadsArrive({settlements: [this], timer: this.gameClock}),
            new BanditRaid({settlements: [this], timer: this.gameClock, addGameMessage: this.addGameMessage, battleCasualtyDeathRate: props.battleCasualtyDeathRate ?? 0.4}),
        ] : [];
        this.tempFactor = seasonToTempFactor(this.gameClock.translatedTime.season);

        // §4.2 Army strength: sum of (unit count × attack value), modified by leader strategy (see setLeader)
        this.armyStrength = new Variable({ name: "Army strength", owner: this, startingValue: 0,
            modifiers: this.getUnitStorages().map(({ resource, amount }) =>
                new VariableModifier({ name: `${resource.name} attack`, type: addition, startingValue: 0, modifiers: [
                    new VariableModifier({ variable: amount, type: addition }),
                    new VariableModifier({ name: "attack value", startingValue: MilitaryUnits.attackValues[resource.name], type: multiplication })
                ]})
            )
        });

        this.soldiers = new Variable({ name: "soldiers", owner: this, startingValue: 0, modifiers: this.getUnitStorages().map(({ resource, amount }) =>
            new VariableModifier({ name: resource.name, variable: amount, type: addition })
        )});
        this.populationSizeExternal.subscribe(() => this.disarmSurplusSoldiers());

        if (!props.leader) {
            throw Error("no leader");
        } else {
            this.setLeader(props.leader);
        }

        this.adjustCoalDemand();
        this.gameClock.subscribe(() => {
            this.adjustCoalDemand();
        });
    }
    addBuilding(building) {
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
        this.bankrupt.setModifiers([new VariableModifier({variable: leader.faction.bankrupt, type: addition})]);
        if (this.armyStrengthStrategyModifier) {
            this.armyStrength.removeModifier(this.armyStrengthStrategyModifier);
        }
        this.armyStrengthStrategyModifier = new VariableModifier({
            name: "strategy army modifier",
            type: multiplication,
            startingValue: 0,
            modifiers: [
                new VariableModifier({ variable: leader.strategy, type: addition }),
                new VariableModifier({
                    type: invLogit,
                    invLogitSpeed: 3,
                    bias: 0.8,
                    scale: 0.45,
                    startingValue: 0.5,
                    customPriority: priority.exponentiation + 1
                })
            ]
        });
        this.armyStrength.addModifier(this.armyStrengthStrategyModifier);
        this.localLegitimacy = new Variable({name: "Local legitimacy", startingValue: 0, modifiers: [
            new VariableModifier({variable: this.leader.legitimacy, type: addition})
        ]});
        let diplomacySupport = new Variable({name: "Leader Diplomacy effect", startingValue:0, modifiers: [
            new VariableModifier({variable: this.leader.diplomacy, type: scaledAddition,
                priority: addition, offset:0,  bias: 0.0, scale: 0.1
            })
        ]});
        this.support = new Variable({startingValue: -1, name: "popular support", modifiers: [
            new VariableModifier({variable: this.happiness, type: addition}),
            new VariableModifier({variable: this.localLegitimacy, type: addition}),
            new VariableModifier({variable: diplomacySupport, type: addition})
        ]});
        this.rebellionSupport = new Variable({startingValue: 0, name: "rebellion support", min: new Variable({startingValue: 0}), modifiers: [
            new VariableModifier({variable: this.support, type: addition}),
            new VariableModifier({startingValue: -1, type: multiplication})
        ]});
        let zero = new Variable({startingValue: 0});
        this.totalRebellionSupport = new Cumulator({startingValue: 0, name: "total rebellion support",
            min: zero, modifiers: [
            new VariableModifier({variable: this.rebellionSupport, type: addition})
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
        this.setLeader(newLeader);
        // The rebels take half of the gold, but none of the debt
        const goldTaken = Math.max(0, oldLeader.faction.treasury.baseValue) / 2;
        oldLeader.faction.addToTreasury(-goldTaken, `taken by the rebels of ${this.name}`);
        this.addToTreasury(goldTaken, `taken from ${oldLeader.name}`);
        if (oldLeader.isPlayer) {
            this.handleRebellion(this, goldTaken);
        }
        this.rebellionOngoing = false;
    }
    removeLeader() { // This should never really get called other than by setLeader I guess?
        this.leader.removeSettlement(this);
        this.leader = null;
        this.support = new Variable({startingValue: 0, name: "popular support"})
    }
    populateBuildings() {
        this.adjustJobs();
    }
    adjustCoalDemand() {
        let tempFactor = seasonToTempFactor(this.gameClock.translatedTime.season);
        if (tempFactor !== this.tempFactor) {
            this.popDemands.coal.idealAmount.setNewBaseValue(1 - 0.5*tempFactor, 'determined by season');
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
    adjustJobs() {
        if (this.unemployed.currentValue === 0) {
            return
        }
        let allJobsFilled = false;
        while (this.unemployed.currentValue !== 0 && !allJobsFilled) {
            let unemployed = this.unemployed.currentValue;
            let direction = this.unemployed.currentValue / Math.abs(this.unemployed.currentValue);
            let priorities = this.resourceBuildings.map((building, i) => {
                return this.calculateBuildingJobPriority(building, i);
            });
            priorities = priorities.sort((a, b) => {return direction*(b.priority - a.priority)});
            allJobsFilled = true;
            for (const priority of priorities) {
                if (priority.building.emptyJobs.currentValue >= direction && priority.building.filledJobs.currentValue >= -direction) {
                    let alertsBefore = priority.building.alerts.length;
                    this.addWorkersToBuilding(priority.building, direction);
                    let alertsAfter = priority.building.alerts.length;
                    if  (alertsBefore < alertsAfter) {
                        this.addWorkersToBuilding(priority.building, -direction);
                    } else if (this.unemployed.currentValue !== unemployed) {
                        allJobsFilled = false;
                        break;
                    }
                }
            }
        }
    }
    addToDesiredRation(ration, amount) {
        ration.setNewBaseValue(ration.currentValue + amount, "user set new ration", 0);
    }
    addToBuildingSize(building, direction) {
        if (direction === 1) {
            building.build(this.resourceStorages);
        } else if (direction === -1 ) {
            building.demolish();
        } else {
            throw Error("dont know what do");
        }
    }
    upgradeBuilding(building, direction) {
        if (direction === 1) {
            building.upgrade(this.resourceStorages);
        } else if (direction === -1 ) {
            building.downgrade(this.resourceStorages);
        } else {
            throw Error("dont know what do");
        }
    }
    canResearch(research) {
        if (research.researched) {
            return false;
        }
        let researchStorage = this.resourceStorages.find(resourceStorage => resourceStorage.resource === Resources.research);
        if (researchStorage.amount.baseValue >= research.researchCost) {
            return true;
        }
        return false;
    }
    activateResearch(research) {
        let researchStorage = this.resourceStorages.find(resourceStorage => resourceStorage.resource === Resources.research);
        if (!this.canResearch(research)) {
            return;
        }
        researchStorage.oneOffDemand(research.researchCost);
        for (const researchBonus of research.researchBonuses) {
            this.activateBonus(researchBonus);
        }
        research.researched = true;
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
            this.localPriceModifiers[resource.name] = new Variable({startingValue:1})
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
    recalculatePrices(bankrupt) {
        getDefaultBuildings().forEach(building => {
            this.idealPrices[building.outputResource.name] = building.getIdealisedPrice(this.localPriceModifiers);
        })
        this.market.setNewIdealPrices(this.idealPrices);
    }
    getBuildings() {
        return this.otherBuildings.concat(this.resourceBuildings);
    }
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

    getUnitStorages() {
        return this.resourceStorages.filter(rs => MilitaryUnits.allUnitNames.includes(rs.resource.name));
    }

    /** If there are more soldiers than people, the weakest hand in their weapons */
    disarmSurplusSoldiers() {
        let surplus = this.soldiers.currentValue - this.populationSizeExternal.currentValue;
        const attackValue = unitStorage => MilitaryUnits.attackValues[unitStorage.resource.name];
        const weakestFirst = this.getUnitStorages().sort((a, b) => attackValue(a) - attackValue(b));
        for (const { resource, amount } of weakestFirst) {
            const count = Math.min(surplus, amount.baseValue);
            if (count > 0) {
                this.disarmSoldiers(resource, count);
                surplus -= count;
            }
        }
    }

    /**
     * §4.2 Arm soldiers: convert weapons → armed unit resource. armyStrength follows the number of units.
     * There can't be more soldiers than people.
     * @param {Resource} unitResource - the unit type (e.g. Resources.ironSpears)
     * @param {number} count - number of soldiers to arm
     * @returns {boolean} true if successful
     */
    armSoldiers(unitResource, count) {
        const weaponCostEntry = MilitaryUnits.weaponCosts[unitResource.name];
        if (!weaponCostEntry) {
            Logger.warn(`armSoldiers: no weapon cost entry for "${unitResource.name}"`);
            return false;
        }
        const weaponResource = Resources[weaponCostEntry.resourceName];
        const weaponStorage = this.resourceStorages.find(rs => rs.resource === weaponResource);
        if (!weaponStorage) {
            Logger.warn(`armSoldiers: weapon storage not found for "${weaponCostEntry.resourceName}"`);
            return false;
        }
        const needed = weaponCostEntry.amount * count;
        const have = weaponStorage.amount.baseValue;
        const haveCurrentValue = weaponStorage.amount.currentValue;
        if (have < needed) {
            Logger.warn(`armSoldiers: insufficient ${weaponCostEntry.resourceName} — need ${needed}, have baseValue=${have} currentValue=${haveCurrentValue}`, { unit: unitResource.name });
            return false;
        }
        if (this.soldiers.currentValue + count > this.populationSizeExternal.currentValue) {
            Logger.warn(`armSoldiers: not enough people for ${count} more soldiers`, { unit: unitResource.name });
            return false;
        }
        weaponStorage.oneOffDemand(weaponCostEntry.amount * count, `arm ${unitResource.name}`);
        const unitStorage = this.resourceStorages.find(rs => rs.resource === unitResource);
        if (!unitStorage) return false;
        unitStorage.oneOffSupply(count, `arm ${unitResource.name}`);
        Logger.debug(`Armed soldiers: ${count}× ${unitResource.name}`, {
            settlement: this.name,
            unit: unitResource.name,
            count,
            newArmyStrength: this.armyStrength?.currentValue,
            day: this.gameClock?.currentValue,
        });
        return true;
    }

    /**
     * §4.2 Disarm soldiers: remove armed unit resource, return weapons to storage.
     * @param {Resource} unitResource - the unit type
     * @param {number} count - number of soldiers to disarm
     * @returns {boolean} true if successful
     */
    disarmSoldiers(unitResource, count) {
        const unitStorage = this.resourceStorages.find(rs => rs.resource === unitResource);
        if (!unitStorage || unitStorage.amount.baseValue < count) return false;
        Logger.debug(`Disarmed soldiers: ${count}× ${unitResource.name}`, {
            settlement: this.name,
            unit: unitResource.name,
            count,
            day: this.gameClock?.currentValue,
        });
        unitStorage.oneOffDemand(count, `disarm ${unitResource.name}`);
        // Return weapons to storage
        const weaponCostEntry = MilitaryUnits.weaponCosts[unitResource.name];
        if (weaponCostEntry) {
            const weaponResource = Resources[weaponCostEntry.resourceName];
            const weaponStorage = this.resourceStorages.find(rs => rs.resource === weaponResource);
            if (weaponStorage) {
                weaponStorage.oneOffSupply(weaponCostEntry.amount * count, `disarm ${unitResource.name}`);
            }
        }
        return true;
    }

    /**
     * Soldiers who die leave both the army and the population, and their weapons are lost.
     * @param {string[]} unitNames - the units that the dead come from; each soldier is equally likely to die
     * @param {number} count
     */
    killSoldiers(unitNames, count) {
        if (count <= 0) return;
        const soldiers = this.resourceStorages.filter(rs => unitNames.includes(rs.resource.name))
            .flatMap(unitStorage => Array(Math.floor(unitStorage.amount.baseValue)).fill(unitStorage));
        for (let i = 0; i < count; i++) {
            const [unitStorage] = soldiers.splice(Math.floor(Math.random() * soldiers.length), 1);
            unitStorage.oneOffDemand(1, 'killed in battle');
        }
        this.populationSizeInternal.setNewBaseValue(Math.max(1, this.populationSizeInternal.baseValue - count), `${count} killed in battle`);
    }
}
