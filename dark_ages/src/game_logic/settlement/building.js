import {VariableModifier, Variable, addition, subtraction, multiplication, division, roundTo, CumulatorComponent, VariableComponent } from '../UIUtils.js';
import { titleCase, CustomTooltip, roundNumber } from '../utils.js';
import React from 'react';
import UIBase from '../UIBase';
import {Resources} from './resource.js'
import { MilitaryUnits } from './military.js';
import { usePriority } from './allocation.js';
import Grid from  '@mui/material/Grid';
import Button from '@mui/material/Button';
import {Logger} from '../logger.js';
import { ThemeContext } from '../theme';

const outputResourceChange = "new output resource";

/**
 * What the text of a cost adds: how much is missing, or how much of it comes from what is added today. Building may use
 * the stock at the end of today, which the screen shows, but not more (open question 37).
 */
function costText(resourceStorage, cost, digits, missingText) {
    const available = resourceStorage.getAvailableToBuild();
    if (available < cost) {
        return missingText(roundNumber(cost - available, digits));
    }
    const fromToday = cost - resourceStorage.amount.baseValue;
    return fromToday > 0 ? ` (${roundNumber(fromToday, digits)} of it from what is added today)` : '';
}
const inputResourceChange = "new input resource";
export class Building {
    constructor(props) {
        this.name = props.name; // The kind of building, which effects of research, terrain and traits are for
        this.id = props.id || props.name; // This one building. Only differs from the name if a settlement has two of a kind
        this.displayName = props.displayName || props.name;
        this.currentUpgradeIndex = 0;
        let zero = new Variable({startingValue: 0});
        this.startingSize = props.startingSize || 0;
        let maxSize = props.maxSize ? new Variable({startingValue: props.maxSize}) : undefined;
        this.size = new Variable({owner: this, name:"building size", startingValue: this.startingSize, min: zero, max: maxSize, modifiers:[]});
        this.buildInputs = props.buildInputs;
        this.unlocked = (props.unlocked || this.size.currentValue > 0) ? true : false;
        this.upgrades = props.upgrades || [];
        this.flammable = props.flammable || false;
        this.upgrades = this.upgrades.map(upgrade => {
            return new BuildingUpgrade({name: upgrade.name, newBuildCost: upgrade.newBuildCost, newDisplayName: upgrade.newDisplayName, 
                changes: upgrade.changes.map(changes => {
                    if (changes[0] === outputResourceChange) {
                        return new NewOutputResource({newResource: changes[1]});
                    } else if (changes[0] === inputResourceChange) {
                        return new NewInputResources({newResources: changes[1]});
                    } else {
                        throw Error("not implemented");
                    }
            })});
        });
    }
    canBuild(resourceStorages) {
        if (this.size.max && this.size.currentValue === this.size.max.currentValue) {
            return false;
        }
        for (const inputResource of this.buildInputs) {
            let resourceStorage = resourceStorages.find(r => r.resource === inputResource[0]);
            if (resourceStorage.getAvailableToBuild() < inputResource[1]) { // The stock at the end of today (open question 37)
                return false;
            }
        }
        return true;
    }
    /** The name the player sees changes with an upgrade, e.g. Mud Huts to Wooden Huts. So does the name of the production. */
    setDisplayName(displayName) {
        this.displayName = displayName;
        if (this.totalProduction) {
            this.totalProduction.name = `${displayName} production`;
        }
    }
    getBuildText(resourceStorages) {
        if (this.size.max && this.size.currentValue === this.size.max.currentValue) {
            return [`This building can't get any larger than size ${this.size.max.currentValue}`]
        }
        let buildText = ['Will increase size by 1', ...(this.size.max ? [`\nIt can't get larger than size ${this.size.max.currentValue}`] : [])];
        for (const inputResource of this.buildInputs) {
            let resourceStorage = resourceStorages.find(r => r.resource === inputResource[0]);
            let text = `\nCosts ${roundNumber(inputResource[1], 3)} ${inputResource[0].name}` ;
            text += costText(resourceStorage, inputResource[1], 3, missing => `, need another ${missing}`);
            buildText.push(text);
        }
        return buildText;
    }
    build(resourceStorages) {
        if (this.canBuild(resourceStorages)) {
            for (const inputResource of this.buildInputs) {
                let resourceStorage = resourceStorages.find(r => r.resource === inputResource[0]);
                resourceStorage.payToday(inputResource[1], `build ${this.displayName}`);
            }
            this.size.setNewBaseValue(this.size.baseValue + 1, "build", 0);
        }
    }
    demolish() {
        this.size.setNewBaseValue(this.size.baseValue - 1, "demolish", 0);
    }
    forceNewSize(newSize) {
        this.size.setNewBaseValue(newSize, "force change (by event)", 0);
    }
    canUpgrade(resourceStorages) {
        if (!this.upgrades || !this.upgrades[this.currentUpgradeIndex]) {
            return false;
        }
        return this.upgrades[this.currentUpgradeIndex].canUpgrade(resourceStorages, this);
        
    }
    canDowngrade(resourceStorages) {
        if (!this.upgrades || !this.upgrades[this.currentUpgradeIndex - 1]) {
            return false;
        }
        return this.upgrades[this.currentUpgradeIndex - 1].canDowngrade(resourceStorages, this);
    }
    getUpgradeText(resourceStorages) {
        if (!this.upgrades || !this.upgrades[this.currentUpgradeIndex]) {
            return [];
        }
        return this.upgrades[this.currentUpgradeIndex].upgradeText(resourceStorages, this).concat(this.getDestroyedText(resourceStorages, 1));
    }
    getDowngradeText(resourceStorages) {
        const upgrade = this.upgrades[this.currentUpgradeIndex - 1];
        if (!upgrade || !upgrade.upgraded) {
            return [];
        }
        return [`Undo ${upgrade.name}, which gives nothing back`, ...this.getDestroyedText(resourceStorages, -1)];
    }
    getDemolishText(resourceStorages) {
        return ['Will reduce size by 1'];
    }
    /**
     * The stock that an upgrade or downgrade destroys: a building that makes other goods destroys the stock of what it
     * made before (quirks 4.8 and 4.9). Both ways that is what it makes now. Returns { storage, amount } or null.
     */
    getStockDestroyed(resourceStorages, direction) {
        const upgrade = this.upgrades[direction > 0 ? this.currentUpgradeIndex : this.currentUpgradeIndex - 1];
        const changesOutput = upgrade && upgrade.changes.some(change => change instanceof NewOutputResource);
        const storage = changesOutput && resourceStorages.find(storage => storage.resource === this.outputResource);
        return storage && storage.cumulates && storage.amount.baseValue > 0 ? { storage, amount: storage.amount.baseValue } : null;
    }
    getDestroyedText(resourceStorages, direction) {
        const destroyed = this.getStockDestroyed(resourceStorages, direction);
        if (!destroyed) return [];
        const { resource } = destroyed.storage;
        // Weapons in the hands of soldiers are not in the stock (question 61)
        const isWeapon = Object.values(MilitaryUnits.weaponCosts).some(({ resourceName }) => Resources[resourceName] === resource);
        return [
            // What is used today is not destroyed, so the exact amount is only known afterwards
            `Destroys the stock of ${resource.name}: ${roundNumber(destroyed.amount, 1)}, less what is used today`,
            ...(isWeapon ? [`To keep the ${resource.name}, arm citizens with it first: soldiers keep their weapons`] : []),
        ];
    }
    /** `force` ignores research and missing resources, but there still has to be another upgrade */
    upgrade(resourceStorages, force=false) {
        if (!force && !this.canUpgrade(resourceStorages)) {
            return;
        }
        this.upgrades[this.currentUpgradeIndex].upgrade(resourceStorages, this);
        this.currentUpgradeIndex += 1;
    }
    downgrade(resourceStorages) {
        if (!this.canDowngrade(resourceStorages)) {
            return;
        }
        this.currentUpgradeIndex -= 1;
        this.upgrades[this.currentUpgradeIndex].downgrade(resourceStorages, this);
    }
}

export class BuildingUpgradeChange {
    activate(building) {
        throw Error("Not implemented");
    }
    deactivate(building) {
        throw Error("Not implemented");
    }
    getText(building) {
        throw Error("Not implemented");
    }
}

export class NewOutputResource extends BuildingUpgradeChange {
    constructor(props) {
        super(props);
        this.newResource = props.newResource;
    }
    activate(building, resourceStorages) {
        this.oldResource = building.outputResource;
        building.changeOutputResource(this.newResource, true); // Destroy the old resource in case the effect conflict (e.g. tools)
    }
    deactivate(building, resourceStorages) {
        building.changeOutputResource(this.oldResource, true); // Destroy the old resource in case the effect conflict (e.g. tools)
    }
    getText(building, resourceStorages) {
        return `${building.displayName} will now produce ${this.newResource.name} instead of ${building.outputResource.name}`;
    }
}

export class NewInputResources extends BuildingUpgradeChange {
    constructor(props) {
        super(props);
        this.newResources = props.newResources;
    }
    activate(building, resourceStorages) {
        this.oldResources = building.inputResources;
        building.changeInputResources(this.newResources);
    }
    deactivate(building, resourceStorages) {
        building.changeInputResources(this.oldResources);
    }
    getText(building, resourceStorages) {
        return `${building.displayName} will now need ${this.newResources.map(resource => resource.resource.name).join(", ")} instead of ${building.inputResources.map(resource => resource.resource.name).join(", ")}`;
    }
}

export class BuildingUpgrade {
    constructor(props) {
        this.name = props.name;
        this.changes = props.changes;
        this.newBuildCost = props.newBuildCost;
        this.unlocked = props.unlocked || false;
        this.upgraded = false;
        this.newDisplayName = props.newDisplayName;
    }
    canUpgrade(resourceStorages, building) {
        if (!this.unlocked || this.upgraded) {
            return false;
        } // add pop demand resource for the new resources, add upgrade text and can upgrade/downgrade
        for (const buildCost of this.newBuildCost) {
            // Free at size 0, on purpose: after the upgrade every new size costs the upgraded price, so nothing is skipped
            let amountNeeded = buildCost[1]*building.size.currentValue;
            let resourceStorage = resourceStorages.find(resourceStorage => resourceStorage.resource === buildCost[0])
            if (amountNeeded > resourceStorage.getAvailableToBuild()) { // The stock at the end of today (open question 37)
                return false;
            }
        }
        return true;
    }
    canDowngrade(resourceStorages, building) {
        return this.upgraded;
    }
    upgradeText(resourceStorages, building) {
        let upgradeText = this.changes.map(upgrade => upgrade.getText(building));
        if (building.size.currentValue === 0 && this.newBuildCost.length > 0) {
            // The cost is per size, so nothing at size 0 (decided, open question 4)
            upgradeText.push(`Free at size 0 (each size costs ${this.newBuildCost.map(([resource, amount]) => `${roundNumber(amount)} ${resource.name}`).join(', ')})`);
        }
        for (const buildCost of building.size.currentValue === 0 ? [] : this.newBuildCost) {
            let amountNeeded = buildCost[1]*building.size.currentValue;
            let resourceStorage = resourceStorages.find(resourceStorage => resourceStorage.resource === buildCost[0])
            let resourceText = `Need ${roundNumber(amountNeeded)} ${buildCost[0].name}`
            resourceText += costText(resourceStorage, amountNeeded, 3, missing => `, need ${missing} more`);
            upgradeText.push(resourceText);
        }
        if (!this.unlocked) {
            upgradeText.push('Not yet unlocked, you may need to research this');
        }
        return upgradeText;
    }
    /** Called by Building.upgrade(), which checks if it is allowed. Resources that are missing (if forced) are not paid. */
    upgrade(resourceStorages, building) {
        for (const buildCost of this.newBuildCost) {
            let amountNeeded = buildCost[1]*building.size.currentValue;
            let resourceStorage = resourceStorages.find(resourceStorage => resourceStorage.resource === buildCost[0])
            if (amountNeeded <= resourceStorage.getAvailableToBuild()) {
                resourceStorage.payToday(amountNeeded, `upgrade: ${this.name}`);
            }
        }
        this.changes.forEach(change => change.activate(building, resourceStorages));
        this.oldBuildCost = building.buildInputs;
        building.buildInputs = this.newBuildCost || building.buildInputs;
        this.oldDisplayName = building.displayName;
        building.setDisplayName(this.newDisplayName || building.displayName);
        this.upgraded = true;
    }
    downgrade(resourceStorages, building) {
        this.changes.forEach(change => change.deactivate(building, resourceStorages));
        building.buildInputs = this.oldBuildCost;
        building.setDisplayName(this.oldDisplayName);
        this.upgraded = false;
    }
}

export class ResourceBuilding extends Building {
    constructor(props) {
        super(props);
        let zero = new Variable({startingValue: 0});
        this.resourceStorages = props.resourceStorages;
        if (!this.resourceStorages) {
            throw Error("need storage");
        }
        this.outputResource = props.outputResource;
        this.productivityModifiers = props.productivityModifiers;        
        if (!this.productivityModifiers) {
            throw Error('Need a productivity modifier');
        };
        this.productivity = new Variable({owner: this, name:"productivity", startingValue: props.startingProductivity || 1, modifiers:[
            ...this.productivityModifiers,
            new VariableModifier({type: roundTo, startingValue: 3, customPriority: 200})
        ]});
        this.startingJobs = props.startingJobs || 0;
        this.sizeJobsMultiplier = props.sizeJobsMultiplier;
        if (this.sizeJobsMultiplier === undefined) {
            throw Error('Need a sizeJobsMultiplier');
        };    
        this.totalJobsModifiers = [
            new VariableModifier({name:"size effect", startingValue:this.sizeJobsMultiplier, type:addition, modifiers: [
                new VariableModifier({variable: this.size, type:multiplication})
            ]})
        ];
        this.totalJobs = new Variable({owner: this, name:"total jobs", startingValue: this.startingJobs, 
            modifiers:this.totalJobsModifiers
        });
        this.filledJobs = new Variable({owner: this, name:"filled jobs", startingValue: props.startingFilledJobs || 0, max: this.totalJobs, min: zero,
            modifiers:[]
        });
        this.filledJobs.subscribe(() => {
            // This helps some other systems behave a bit more sensibly 
            if (this.filledJobs.baseValue > this.filledJobs.max.currentValue) {
                this.filledJobs.setNewBaseValue(this.filledJobs.max.currentValue, 'size changed');
            }
        });
        this.emptyJobs = new Variable({owner: this, name:"empty jobs", startingValue: 0, max: this.totalJobs, min: zero,
            modifiers:[
                new VariableModifier({variable: this.totalJobs, type:addition}),
                new VariableModifier({variable: this.filledJobs, type:subtraction})
            ]
        });
        this.workerProduction = new Variable({name:"production from workers", owner: this, startingValue: this.outputResource.productionRatio, modifiers: [
            new VariableModifier({variable: this.filledJobs, type:multiplication}),
            new VariableModifier({variable: this.productivity, type:multiplication})
        ]})
        this.productionModifiers = [
            new VariableModifier({variable: this.workerProduction, type: addition})
        ];
        if (props.passiveProductionPerSize) {
            this.passiveProduction = new Variable({name:"passive production", startingValue:props.passiveProductionPerSize, modifiers: [
                new VariableModifier({variable: this.size, type:multiplication}),
            ]})
            this.productionModifiers.push(new VariableModifier({type: addition, variable: this.passiveProduction}));
        }
        this.theoreticalProduction = new Variable({owner: this, name:"theoretical total production",
            modifiers: this.productionModifiers
        });
        // The scarcest input limits the production, and the building takes no more of the others than it can use
        this.minPropDemandSatisfied = new Variable({owner: this, name: "proportion of demand satisfied", startingValue: 1});
        this.totalProduction = new Variable({owner: this, name: `${this.displayName} production`, modifiers: [
            new VariableModifier({variable: this.theoreticalProduction, type: addition}),
            new VariableModifier({variable: this.minPropDemandSatisfied, type: multiplication})
        ]});
        this.efficiency = new Variable({owner: this, name:"efficiency", startingValue: 1,
            modifiers: []
        });
        var self = this;
        this.changeInputResources(props.inputResources || []);
        this.alerts = [];
        self.setDemandAlert();
        this.minPropDemandSatisfied.subscribe(() => {
            self.setDemandAlert();
        });
        this.filledJobs.subscribe(() => {
            self.setDemandAlert();
        });
    }
    setNewFilledJobs(villagers) {
        this.filledJobs.setNewBaseValue(villagers, "Set by leader", 0);
    }
    /**
     * What one worker needs of each input a day, at today's productivity: [{resource, amount}]. With an upgrade, what
     * they would need after it. The same as "Need ... per worker" in the tooltip of a working building.
     */
    getInputsPerWorker(upgrade = null) {
        const changeOf = type => upgrade && upgrade.changes.find(change => change instanceof type);
        const inputs = changeOf(NewInputResources) ? changeOf(NewInputResources).newResources : this.inputResources;
        const output = changeOf(NewOutputResource) ? changeOf(NewOutputResource).newResource : this.outputResource;
        const perWorker = output.productionRatio * this.productivity.currentValue / this.efficiency.currentValue;
        return inputs.map(({ resource, multiplier }) => ({ resource, amount: multiplier * perWorker }));
    }
    /** "Each worker needs 0.3 food a day (...)", or null if it needs nothing (open question 44: the tavern and brewery need food) */
    getInputsText(upgrade = null) {
        const inputs = this.getInputsPerWorker(upgrade);
        if (inputs.length === 0) return null;
        const list = inputs.map(({ resource, amount }) => `${roundNumber(amount, 3)} ${resource.name}`).join(' and ');
        return `Each worker ${upgrade ? 'will need' : 'needs'} ${list} a day (at today's productivity, ${roundNumber(this.productivity.currentValue, 2)})`;
    }
    getBuildText(resourceStorages) {
        const inputsText = this.getInputsText();
        return [...super.getBuildText(resourceStorages), ...(inputsText ? [`\n${inputsText}`] : [])];
    }
    getUpgradeText(resourceStorages) {
        const upgrade = this.upgrades[this.currentUpgradeIndex];
        const changesInputs = upgrade && upgrade.changes.some(change => change instanceof NewInputResources);
        const inputsText = changesInputs && this.getInputsText(upgrade);
        return [...super.getUpgradeText(resourceStorages), ...(inputsText ? [inputsText] : [])];
    }
    setDemandAlert() {
        let alert = "Insufficient input resources to work at full capacity!";
        if (this.minPropDemandSatisfied.currentValue < 0.999 && this.filledJobs.currentValue > 0) {
            if (!this.alerts.includes(alert)) {
                this.alerts.push(alert)
            }
        } else {
            this.alerts = this.alerts.filter(a => {return a !== alert;})
        }
        if (this.name.includes("rew")) {
        }
    }
    getIdealisedPrice(localPriceModifiers) {
        let localPriceModifier = localPriceModifiers[this.outputResource.name] ? localPriceModifiers[this.outputResource.name].currentValue : 1;
        let outputProductionRatio = localPriceModifier / (this.outputResource.productionRatio);
        let inputCost = this.inputResources.reduce((prev, resource) => {
            return prev + resource.multiplier*resource.resource.defaultBuilding.getIdealisedPrice(localPriceModifiers);
        }, 0)
        if (isNaN(outputProductionRatio) || isNaN(inputCost)) {
            throw Error("what")
        }
        return outputProductionRatio + inputCost;
    }
    /** The local price factors (Variables) in getIdealisedPrice(): that of the output and those of the inputs, each once */
    getLocalPriceFactors(localPriceModifiers) {
        const own = localPriceModifiers[this.outputResource.name] ? [localPriceModifiers[this.outputResource.name]] : [];
        const all = this.inputResources.reduce((prev, resource) =>
            prev.concat(resource.resource.defaultBuilding.getLocalPriceFactors(localPriceModifiers)), own);
        return [...new Set(all)];
    }
    changeOutputResource(newResource, destroyOld) {
        const oldStorage = this.getStorage(this.outputResource);
        this.outputResource = newResource;
        this.connectToStorages();
        if (destroyOld && oldStorage.cumulates) {
            oldStorage.oneOffDemand(oldStorage.amount.currentValue, "resource destroyed by upgrade");
        }
    }
    changeInputResources(newInputResources) {
        this.inputResources = newInputResources;
        this.inputDemands = newInputResources.map(({ resource, multiplier }) => {
            if (!resource || !multiplier) {
                throw Error("need this stuff");
            }
            return new Variable({ owner: this, name: `${resource.name} demand from ${this.name}`, startingValue: multiplier, modifiers: [
                new VariableModifier({variable: this.theoreticalProduction, type: multiplication}),
                new VariableModifier({variable: this.efficiency, type: division})
            ]});
        });
        this.connectToStorages();
    }
    getStorage(resource) {
        return this.resourceStorages.find(storage => storage.resource === resource);
    }
    /** (Re)places this building in the allocation of its settlement, which decides how much of its inputs there is */
    connectToStorages() {
        const output = this.getStorage(this.outputResource);
        const { allocator } = output;
        if (this.resourceUser) {
            allocator.removeUser(this.resourceUser);
        }
        this.resourceUser = allocator.addUser({
            name: this.name,
            priority: usePriority.buildings,
            needs: this.inputResources.map(({ resource }, i) => ({ storage: this.getStorage(resource), amount: this.inputDemands[i] })),
            makes: { storage: output, amount: this.theoreticalProduction, output: this.totalProduction },
            proportion: this.minPropDemandSatisfied,
            dependsOn: [this.theoreticalProduction, this.efficiency],
        });
    }
}

export class BuildingComponent extends UIBase {
    constructor(props) {
        super(props);
        this.addVariableGetters(['size', 'filledJobs', 'totalJobs', 'totalProduction']
            .map(key => ({ key, get: ({ building }) => building[key] })));
    }
    childRender() {
        this.building = this.props.building;
        const { size, filledJobs, totalJobs, totalProduction } = this.building;
        // On its own row, its production is just "production": the Variable's name repeats the building (open question 75)
        const toolTipVars = this.building instanceof ResourceBuilding ? [size, filledJobs, totalJobs, { variable: totalProduction, label: 'production' }] : [size];
        const theme = this.context;
        const c = theme ? theme.colors : null;

        let extraStyle = {}
        let extraVars = [];
        if (this.building instanceof ResourceBuilding) {
            extraVars = [``, `Output resource: ${this.building.outputResource.name}`];
            if (this.building.workerProduction.currentValue > 0) {
                let outputPerWorker = this.building.workerProduction.currentValue / this.building.filledJobs.currentValue;
                extraVars.push(`Producing ${roundNumber(outputPerWorker, 3)} per worker`);
                if (this.building.inputResources && this.building.inputResources.length > 0) {
                    this.building.inputResources.forEach(inputResource => {
                        extraVars.push(`Need ${roundNumber(inputResource.multiplier*outputPerWorker/this.building.efficiency.currentValue, 3)} of ${inputResource.resource.name} per worker`)
                    });
                }
            }
            if (this.building.alerts.length > 0) {
                extraStyle = {"color": "red"}
                this.building.alerts.forEach(alert => {
                    extraVars.push({text: alert, style: extraStyle})
                })
            }
        }

        // Themed border colour — replaces the hardcoded blue
        const borderColor = c ? c.borderStrong : '#2196f3';
        const cardStyle = {
            border: `1px solid ${borderColor}`,
            borderRadius: '6px',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: c ? c.contentBgAlt : 'transparent',
        };

        const themedBtnSx = c ? {
            borderColor: c.btnBorder,
            color: c.btnText,
            '&:hover': { borderColor: c.accentHover, backgroundColor: c.contentBgHover },
            '&.Mui-disabled': { borderColor: c.borderLight, color: c.textMuted },
        } : {};
        const btnSx = { ...themedBtnSx, fontSize: 12, minWidth: '100%', maxWidth: '100%', minHeight: '100%', maxHeight: '100%' };
        const workerBtnSx = { ...themedBtnSx, minHeight: '100%', maxHeight: '100%', minWidth: '6px', maxWidth: '6px' };

        const nameStyle = c ? { color: c.textPrimary, ...extraStyle } : extraStyle;

        const BUILDING_ICONS = {
            // Farm / food
            'Farm': '🌾',
            'Hunting cabin': '🍖',
            // Housing (base + upgrades use displayName)
            'Mud Huts': '🏚️',
            'Wooden Huts': '🏠',
            'Brick Houses': '🏛️',
            // Lumber / wood
            "Lumberjack's hut": '🪵',
            // Coal / fire
            'Charcoal kiln': '🔥',
            'Coal mine': '🔥',
            'Mountain coal mine': '🔥',
            'Coal pit': '🔥',
            'Peat bog': '🔥',
            // Drinks
            'Brewery': '🍺',
            // Health
            'Apothecary': '🌿',
            // Knowledge
            'Library': '📚',
            // Construction
            'Construction site': '🏗️',
            // Religion / entertainment
            'Church': '⛪',
            'Tavern': '🎭',
            // Roads (base + upgrades)
            'Dirt Paths': '🛤️',
            'Gravel Paths': '🛤️',
            'Brick Roads': '🛤️',
            // Stone
            'Quarry': '🪨',
            "Stonecutter's workshop": '🧱',
            // Iron
            'Iron mine': '⛏️',
            'Bog iron pit': '⛏️',
            // Tools
            'Toolmaker': '🔨',
            'Blacksmith (Iron)': '🔨',
            'Blacksmith (Steel)': '🔨',
            // Bows
            'Bowyer': '🏹',
            // Weapons (base + upgrades)
            'Stone Weapon Maker': '⚔️',
            'Military Blacksmith (Iron)': '⚔️',
            'Military Blacksmith (Steel)': '⚔️',
            // Storage
            'Storage': '📦',
        };
        const buildingIcon = BUILDING_ICONS[titleCase(this.building.displayName)] || '';

        // Shown when the outputStorage prop is provided: the building's own production (if it has workers), and then the
        // whole stock of its good, which other buildings can make or use too (open question 52: both, clearly labelled).
        // For accumulating resources (Cumulator): "🌾 food stock, daily change: +N".
        // For flow/non-accumulating resources (cumulates:false): the excess, green (>0) or red (=0).
        const outputStorage = this.props.outputStorage;
        let changeDisplay = null;
        const productionDisplay = outputStorage && this.building instanceof ResourceBuilding && this.building.sizeJobsMultiplier ? (
            <div style={{ marginTop: '2px', fontSize: '12px' }}>
                <VariableComponent variable={totalProduction} label="production" showOwner={false}
                    description={`What this ${this.building.displayName} makes a day, by itself`} />
            </div>
        ) : null;
        if (outputStorage && outputStorage.amount) {
            const resourceIcon = outputStorage.resource.icon || '';
            if (outputStorage.cumulates) {
                // Accumulating resource: the change of the whole stock
                changeDisplay = (
                    <div style={{ marginTop: '2px' }}>
                        <CumulatorComponent
                            variable={outputStorage.amount}
                            showName={false}
                            showChange={true}
                            showMax={false}
                            deltaOnly={true}
                            deltaLabel={`${resourceIcon} ${outputStorage.resource.name} stock, daily change: `}
                        />
                    </div>
                );
            } else {
                // Flow/non-accumulating resource: show excess colored green (>0) or red (=0)
                const excessVal = outputStorage.amount.currentValue;
                const excessColor = excessVal > 0 ? '#2e7d32' : '#c62828';
                changeDisplay = (
                    <div style={{ marginTop: '2px', fontSize: '11px', fontStyle: 'italic', color: excessColor }}>
                        <span>{resourceIcon} {outputStorage.resource.name} excess: </span>
                        <VariableComponent
                            variable={outputStorage.amount}
                            showName={false}
                            showOwner={false}
                            description={`Excess ${outputStorage.resource.name}: how much is produced beyond what citizens need. Green = surplus, red = none.`}
                            style={{ color: excessColor, fontSize: '11px', fontStyle: 'italic' }}
                        />
                    </div>
                );
            }
        }

        return <Grid container spacing={0.5} style={cardStyle}>
            <Grid item xs={9}>
                <CustomTooltip items={toolTipVars.concat(extraVars)} style={{textAlign:'center', alignItems: "center", justifyContent: "center"}}>
                    <span style={nameStyle} onClick={()=>{Logger.setInspect(this.building)}}>
                        {buildingIcon} {titleCase(this.building.displayName)} {this.building.sizeJobsMultiplier ? <span>{this.building.filledJobs.currentValue}/{this.building.totalJobs.currentValue}</span> : this.building.passiveProduction ? this.building.passiveProduction.currentValue : this.building.size.currentValue}
                    </span>
                </CustomTooltip>
                {productionDisplay}
                {changeDisplay}
            </Grid>
            {this.props.addWorkers && this.props.isPlayerOwned ?
            <Grid item xs={3} style={{textAlign:"center", alignItems: "center", justifyContent: "center"}}>
                <Button variant="outlined" disabled={!this.props.canAddWorkers} onClick={(e) => this.props.addWorkers(e, 1)} sx={workerBtnSx}>+</Button>
                <Button variant="outlined" disabled={!this.props.canRemoveWorkers} onClick={(e) => this.props.addWorkers(e, -1)} sx={workerBtnSx}>-</Button>
            </Grid> : null}
            {this.props.isPlayerOwned ?
            <CustomTooltip items={this.props.buildText} style={{textAlign: "left"}}>
            <Grid item xs={6} style={{textAlign:"center", padding: "2px",alignItems: "center", justifyContent: "center"}}>
                    <Button variant="outlined" disabled={!this.props.canBuild} onClick={(e) => this.props.addToBuildingSize(e, 1)} sx={btnSx}>Build</Button>
            </Grid>
            </CustomTooltip> : null}
            {this.props.isPlayerOwned ?
            <CustomTooltip items={this.props.demolishText || []} style={{textAlign: "left"}}>
            <Grid item xs={6} style={{textAlign:"center", padding: "2px",alignItems: "center", justifyContent: "center"}}>
                <Button variant="outlined" disabled={!this.props.canDemolish} onClick={(e) => this.props.addToBuildingSize(e, -1)} sx={btnSx}>Demolish</Button>
            </Grid>
            </CustomTooltip>  : null}
            {this.props.isPlayerOwned ?
            <CustomTooltip items={this.props.upgradeText} style={{textAlign: "left"}}>
            <Grid item xs={6} style={{textAlign:"center",  padding: "2px",alignItems: "center", justifyContent: "center"}}>
                <Button variant="outlined" disabled={!this.props.canUpgrade} onClick={(e) => this.props.upgradeBuilding(e, 1)} sx={btnSx}>Upgrade</Button>
            </Grid>
            </CustomTooltip>  : null}
            {this.props.isPlayerOwned ?
            <CustomTooltip items={this.props.downgradeText || []} style={{textAlign: "left"}}>
            <Grid item xs={6} style={{textAlign:"center",  padding: "2px",alignItems: "center", justifyContent: "center"}}>
                <Button variant="outlined" disabled={!this.props.canDowngrade} onClick={(e) => this.props.upgradeBuilding(e, -1)} sx={btnSx}>Downgrade</Button>
            </Grid>
            </CustomTooltip>  : null}
        </Grid>
    }
}
BuildingComponent.contextType = ThemeContext;


export class Storage extends Building {
    static name = "storage";
    constructor(props) {
        super({name: Storage.name, 
            buildInputs: [[Resources.labourTime, 25], [Resources.wood, 50]],
            ...props
        })
    }
    /** What no longer fits after a demolition. It stays for today, and is then overflow (quirk 5.4) */
    getDemolishText(resourceStorages) {
        const lines = super.getDemolishText(resourceStorages);
        for (const storage of resourceStorages.filter(storage => storage.cumulates && storage.resource.storageMultiplier)) {
            const tooMuch = storage.amount.currentValue - (storage.totalStorage.currentValue - storage.resource.storageMultiplier);
            if (tooMuch > 0 && this.size.currentValue > 0) {
                lines.push(`${roundNumber(tooMuch, 1)} ${storage.resource.name} will no longer fit: at the end of the day, it is sold as overflow up to the trade limit, and the rest is lost`);
            }
        }
        return lines;
    }
}

export class Farm extends ResourceBuilding {
    static name = "farm";
    constructor(props) {
        super({name: Farm.name, 
            outputResource: Resources.food, 
            buildInputs: [[Resources.labourTime, 5], [Resources.wood, 5]],
            flammable: true,
            sizeJobsMultiplier: 5,
            ...props
        })
    }
}

export class HuntingCabin extends ResourceBuilding {
    static name = "hunting cabin";
    static maxSize = 3;
    constructor(props) {
        super({name: HuntingCabin.name, 
            outputResource: Resources.food, 
            buildInputs: [[Resources.labourTime, 20], [Resources.wood, 25]],
            flammable: true,
            sizeJobsMultiplier: 3,
            startingProductivity: 1.45,
            maxSize: HuntingCabin.maxSize,
            ...props
        })
    }
}

export class Housing extends ResourceBuilding {
    static name = "Mud Huts";
    static woodenHuts = "Wooden Huts";
    static brickHouses = "Brick Houses";
    static upgrades = [   
        {
            name: Housing.woodenHuts,
            newDisplayName: Housing.woodenHuts,
            newBuildCost: [[Resources.labourTime, 50], [Resources.wood, 25]],
            changes: [[outputResourceChange, Resources.woodenHuts]],
        },
        {
            name: Housing.brickHouses,
            newDisplayName: Housing.brickHouses,
            newBuildCost: [[Resources.labourTime, 100], [Resources.stoneBricks, 40]],
            changes: [[outputResourceChange, Resources.brickHouses]]
        }
    ];
    constructor(props) {
        super({name: Housing.name, 
            outputResource: Resources.mudHuts, 
            buildInputs: [[Resources.labourTime, 30]],
            sizeJobsMultiplier: 0,
            passiveProductionPerSize: 10,
            upgrades: Housing.upgrades,
            flammable: true,
            ...props
        })
    }
}

export class LumberjacksHut extends ResourceBuilding {
    static name = "lumberjack's hut";
    constructor(props) {
        super({name: LumberjacksHut.name, 
            outputResource: Resources.wood, 
            buildInputs: [[Resources.labourTime, 25], [Resources.wood, 40]],
            sizeJobsMultiplier: 3,
            flammable: true,
            ...props
        })
    }
}

export class CharcoalKiln extends ResourceBuilding {
    static name = "charcoal kiln";
    constructor(props) {
        super({name: CharcoalKiln.name, 
            outputResource: Resources.coal, 
            buildInputs: [[Resources.labourTime, 20], [Resources.wood, 30]],
            inputResources: [{resource:Resources.wood, multiplier: 0.3}],
            sizeJobsMultiplier: 3,
            ...props
        })
    }
}

export class Brewery extends ResourceBuilding {
    static name = "brewery";
    constructor(props) {
        super({name: Brewery.name, 
            outputResource: Resources.beer, 
            buildInputs: [[Resources.labourTime, 35], [Resources.wood, 50]],
            inputResources: [{resource:Resources.food, multiplier: 0.2}],
            sizeJobsMultiplier: 3,
            flammable: true,
            ...props
        })
    }
}

export class Apothecary extends ResourceBuilding {
    static name = "apothecary";
    constructor(props) {
        super({name: Apothecary.name, 
            outputResource: Resources.medicinalHerbs, 
            buildInputs: [[Resources.labourTime, 15], [Resources.wood, 25]],
            inputResources: [],
            sizeJobsMultiplier: 2,
            flammable: true,
            ...props
        })
    }
}

export class Library extends ResourceBuilding {
    static name = "library";
    constructor(props) {
        super({name: Library.name, 
            outputResource: Resources.research, 
            buildInputs: [[Resources.labourTime, 50], [Resources.wood, 35]],
            sizeJobsMultiplier: 2,
            flammable: true,
            ...props
        })
    }
}

export class ConstructionSite extends ResourceBuilding {
    static name = "construction site";
    constructor(props) {
        super({name: ConstructionSite.name, 
            outputResource: Resources.labourTime, 
            buildInputs: [[Resources.labourTime, 5], [Resources.wood, 5]],
            sizeJobsMultiplier: 5,
            ...props
        })
    }
}

export class Church extends ResourceBuilding {
    static name = "church";
    constructor(props) {
        super({name: Church.name, 
            outputResource: Resources.religion, 
            buildInputs: [[Resources.labourTime, 100], [Resources.stone, 75]],
            sizeJobsMultiplier: 1,
            flammable: true,
            ...props
        })
    }
}

export class Tavern extends ResourceBuilding {
    static name = "tavern";
    constructor(props) {
        super({name: Tavern.name, 
            outputResource: Resources.entertainment, 
            buildInputs: [[Resources.labourTime, 50], [Resources.wood, 50]],
            inputResources: [{resource:Resources.food, multiplier: 0.1}, {resource:Resources.beer, multiplier: 0.1}],
            sizeJobsMultiplier: 2,
            flammable: true,
            ...props
        })
    }
}

export class Roads extends ResourceBuilding {
    static name = "Roads";
    static gravelPath = "Gravel Paths";
    static brickRoads = "Brick Roads";
    static upgrades = [   
        {
            name: Roads.gravelPath,
            newDisplayName: Roads.gravelPath,
            newBuildCost: [[Resources.labourTime, 50], [Resources.stone, 25]],
            changes: [[outputResourceChange, Resources.gravelPathAccess]],
        },
        {
            name: Roads.brickRoads,
            newDisplayName: Roads.brickRoads,
            newBuildCost: [[Resources.labourTime, 50], [Resources.stoneBricks, 25]],
            changes: [[outputResourceChange, Resources.brickRoadAccess]]
        }
    ];
    constructor(props) {
        super({name: Roads.name, 
            displayName: "Dirt Paths",
            outputResource: Resources.dirtPathAccess, 
            buildInputs: [[Resources.labourTime, 20]],
            sizeJobsMultiplier: 0,
            passiveProductionPerSize: 20,
            upgrades: Roads.upgrades,
            ...props
        })
    }
}

export class Quarry extends ResourceBuilding {
    static name = "quarry";
    constructor(props) {
        super({name: Quarry.name, 
            outputResource: Resources.stone, 
            buildInputs: [[Resources.labourTime, 100], [Resources.wood, 50]],
            sizeJobsMultiplier: 3,
            ...props
        })
    }
}

export class Stonecutters extends ResourceBuilding {
    static name = "stonecutter's workshop";
    constructor(props) {
        super({name: Stonecutters.name, 
            outputResource: Resources.stoneBricks, 
            buildInputs: [[Resources.labourTime, 25], [Resources.wood, 25]],
            inputResources: [{resource:Resources.stone, multiplier: 2}, {resource:Resources.wood, multiplier: 2}],
            sizeJobsMultiplier: 3,
            ...props
        })
    }
}

export class IronMine extends ResourceBuilding {
    static name = "iron mine";
    constructor(props) {
        super({name: IronMine.name, 
            outputResource: Resources.iron, 
            buildInputs: [[Resources.labourTime, 130], [Resources.wood, 50]],
            sizeJobsMultiplier: 3,
            ...props
        })
    }
}

export class BogIronPit extends ResourceBuilding {
    static name = "bog iron pit";
    static maxSize = 2;
    constructor(props) {
        super({name: BogIronPit.name, 
            outputResource: Resources.iron, 
            buildInputs: [[Resources.labourTime, 40], [Resources.wood, 20]],
            sizeJobsMultiplier: 4,
            maxSize: BogIronPit.maxSize,
            startingProductivity: 1.35, 
            ...props
        })
    }
}

export class CoalMine extends ResourceBuilding {
    static name = "coal mine";
    static maxSize = 4;
    constructor(props) {
        super({name: CoalMine.name, 
            outputResource: Resources.coal, 
            buildInputs: [[Resources.labourTime, 100], [Resources.wood, 50]],
            sizeJobsMultiplier: 3,
            maxSize: CoalMine.maxSize,
            startingProductivity: 1.35,
            ...props
        })
    }
}

export class CoalPit extends ResourceBuilding {
    static name = "coal pit";
    static maxSize = 2;
    constructor(props) {
        super({name: CoalPit.name, 
            outputResource: Resources.coal, 
            buildInputs: [[Resources.labourTime, 30], [Resources.wood, 20]],
            sizeJobsMultiplier: 4,
            maxSize: CoalPit.maxSize,
            startingProductivity: 1.65, 
            ...props
        })
    }
}

export class PeatBog extends ResourceBuilding {
    static name = "peat bog";
    static maxSize = 2;
    constructor(props) {
        super({name: PeatBog.name, 
            outputResource: Resources.coal, 
            buildInputs: [[Resources.labourTime, 30]],
            sizeJobsMultiplier: 3,
            maxSize: PeatBog.maxSize,
            ...props
        })
    }
}

export class Toolmaker extends ResourceBuilding {
    static name = "toolmaker";
    static ironBlacksmith = "Blacksmith (Iron)";
    static steelBlacksmith = "Blacksmith (Steel)";
    static upgrades = [   
        {
            name: Toolmaker.ironBlacksmith,
            newDisplayName: Toolmaker.ironBlacksmith,
            newBuildCost: [[Resources.labourTime, 50], [Resources.stoneBricks, 25], [Resources.iron, 25]],
            changes: [[outputResourceChange, Resources.ironTools], [inputResourceChange, [{resource:Resources.iron, multiplier: 0.05}, {resource:Resources.coal, multiplier: 0.1}, {resource:Resources.wood, multiplier: 0.05}]]],
        },
        {
            name: Toolmaker.steelBlacksmith,
            newDisplayName: Toolmaker.steelBlacksmith,
            newBuildCost: [[Resources.labourTime, 50], [Resources.stoneBricks, 25], [Resources.iron, 25]],
            changes: [[outputResourceChange, Resources.steelTools], [inputResourceChange, [{resource:Resources.iron, multiplier: 0.05}, {resource:Resources.coal, multiplier: 0.2}, {resource:Resources.wood, multiplier: 0.05}]]]
        }
    ];
    constructor(props) {
        super({name: Toolmaker.name, 
            outputResource: Resources.stoneTools, 
            buildInputs: [[Resources.labourTime, 25], [Resources.wood, 25], [Resources.stone, 20]],
            inputResources: [{resource:Resources.stone, multiplier: 0.05}, {resource:Resources.wood, multiplier: 0.05}],
            sizeJobsMultiplier: 2,
            upgrades: Toolmaker.upgrades,
            flammable: true,
            ...props
        })
    }
}

export class Bowyer extends ResourceBuilding {
    static name = "bowyer";
    constructor(props) {
        super({name: Bowyer.name, 
            outputResource: Resources.bows, 
            buildInputs: [[Resources.labourTime, 25], [Resources.wood, 25], [Resources.stone, 5]],
            inputResources: [{resource:Resources.wood, multiplier: 0.2}],
            sizeJobsMultiplier: 2,
            ...props
        })
    }
}

export class WeaponMaker extends ResourceBuilding {
    static name = "Stone Weapon Maker";
    static ironBlacksmith = "Military Blacksmith (Iron)";
    static steelBlacksmith = "Military Blacksmith (Steel)";
    static upgrades = [   
        {
            name: WeaponMaker.ironBlacksmith,
            newDisplayName: WeaponMaker.ironBlacksmith,
            newBuildCost: [[Resources.labourTime, 50], [Resources.stoneBricks, 25], [Resources.iron, 25]],
            changes: [[outputResourceChange, Resources.ironWeaponry], [inputResourceChange, [{resource:Resources.iron, multiplier: 0.5}, {resource:Resources.coal, multiplier: 0.5}]]],
        },
        {
            name: WeaponMaker.steelBlacksmith,
            newDisplayName: WeaponMaker.steelBlacksmith,
            newBuildCost: [[Resources.labourTime, 50], [Resources.stoneBricks, 25], [Resources.iron, 25]],
            changes: [[outputResourceChange, Resources.steelWeaponry], [inputResourceChange, [{resource:Resources.iron, multiplier: 0.5}, {resource:Resources.coal, multiplier: 0.5}]]]
        }
    ];
    constructor(props) {
        super({name: WeaponMaker.name, 
            outputResource: Resources.stoneWeaponry, 
            buildInputs: [[Resources.labourTime, 25], [Resources.wood, 25], [Resources.stone, 20]],
            inputResources: [{resource:Resources.stone, multiplier: 0.2}, {resource:Resources.wood, multiplier: 0.15}],
            sizeJobsMultiplier: 2,
            upgrades: WeaponMaker.upgrades,
            ...props
        })
    }
}