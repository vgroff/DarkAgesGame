import React from "react";
import { Logger } from "../logger";
import { CustomTooltip, titleCase } from "../utils";
import { AddNewBuildingBonus, SpecificBuildingMaxSizeBonus, SpecificBuildingProductivityBonus } from "./bonus";
import { Apothecary, BogIronPit, CoalMine, CoalPit, ConstructionSite, Farm, HuntingCabin, IronMine, LumberjacksHut, PeatBog } from "./building";


class Terrain {
    constructor(props) {
        this.name = props.name;
        this.bonuses = props.bonuses;
        this.bonuses.forEach(bonus => bonus.setOrigin(`terrain ${this.name}`))
    }
    /** The largest size that a building can have on this terrain (Infinity if there is no limit), like SpecificBuildingMaxSizeBonus does it */
    getMaxSize(Building) {
        const bonuses = this.bonuses.filter(bonus => bonus instanceof SpecificBuildingMaxSizeBonus && bonus.buildingName === Building.name);
        if (Building.maxSize === undefined && bonuses.length === 0) {
            return Infinity;
        }
        return bonuses.reduce((size, bonus) => size + bonus.amount, Building.maxSize ?? 0);
    }
    getEffectList() {
        let effectList = []
        for (const bonus of this.bonuses) {
            effectList.push(bonus.getEffectText());
        }
        return effectList;
    }
}

export class TerrainComponent extends React.Component {
    render() {
        const { terrain } = this.props;
        return <CustomTooltip items={terrain.getEffectList()} style={{textAlign:'center', alignItems: "center", justifyContent: "center"}}>
            <span style={{}} onClick={()=>{Logger.setInspect(terrain)}}>{this.props.prefix ? "Terrain: " : null}{titleCase(terrain.name)}</span>
        </CustomTooltip>
    }
}

TerrainComponent.defaultProps = {
    prefix: false
}

export class NoTerrain extends Terrain {
    static name = "NoTerrain";
    constructor() {
        super({name: "No Terrain", bonuses: []})
    }
}

export class Farmlands extends Terrain {
    static name = "Farmlands";
    constructor() {
        super({name: "Farmlands", bonuses: [
            new AddNewBuildingBonus({buildingType: CoalPit, size: 0}),
            new SpecificBuildingProductivityBonus({building: Farm.name, amount: 1.05}),
            new SpecificBuildingProductivityBonus({building: Apothecary.name, amount: 0.9}),
            new SpecificBuildingProductivityBonus({building: LumberjacksHut.name, amount: 0.85})
        ]})
    }
}

export class Woodlands extends Terrain {
    static name = "Woodlands";
    constructor() {
        super({name: "Woodlands", bonuses: [
            new SpecificBuildingProductivityBonus({building: Farm.name, amount: 0.85}),
            new SpecificBuildingProductivityBonus({building: ConstructionSite.name, amount: 0.85}),
            new SpecificBuildingProductivityBonus({building: HuntingCabin.name, amount: 1.2}),
            new SpecificBuildingMaxSizeBonus({building: HuntingCabin.name, amount: 3}),
            new SpecificBuildingProductivityBonus({building: Apothecary.name, amount: 1.25}),
            new SpecificBuildingProductivityBonus({building: LumberjacksHut.name, amount: 1.2})
        ]})
    }
}

export class Marshlands extends Terrain {
    static name = "Marshlands";
    constructor() {
        super({name: "Marshlands", bonuses: [
            new AddNewBuildingBonus({buildingType: BogIronPit}),
            new AddNewBuildingBonus({buildingType: PeatBog, size: 2, unlocked: true}),
            new SpecificBuildingMaxSizeBonus({building: CoalMine.name, amount: 3}),
            new SpecificBuildingProductivityBonus({building: Farm.name, amount: 0.95}),
            new SpecificBuildingProductivityBonus({building: ConstructionSite.name, amount: 0.8}),
            new SpecificBuildingProductivityBonus({building: Apothecary.name, amount: 1.2}),
        ]})
    }
}

export class Mountains extends Terrain {
    static name = "Mountains";
    static coalMineId = "mountain coal mine"; // Every settlement has a coal mine too, so this one has its own id
    static coalMineDisplayName = "Mountain coal mine"; // And its own name on the screen (open question 33)
    constructor() {
        super({name: "Mountains", bonuses: [
            new AddNewBuildingBonus({buildingType: CoalMine, id: Mountains.coalMineId, displayName: Mountains.coalMineDisplayName, size: 1, unlocked: true}),
            new SpecificBuildingMaxSizeBonus({building: CoalMine.name, amount: 5}),
            new SpecificBuildingProductivityBonus({building: Farm.name, amount: 0.9}),
            new SpecificBuildingProductivityBonus({building: ConstructionSite.name, amount: 0.85}),
            new SpecificBuildingProductivityBonus({building: Apothecary.name, amount: 1.2}),
            new SpecificBuildingProductivityBonus({building: IronMine.name, amount: 1.35}),
            new SpecificBuildingProductivityBonus({building: CoalMine.name, amount: 1.35})
        ]})
    }
}

/** By class name, as scenarios name them */
export const Terrains = { Marshlands, Farmlands, Woodlands, Mountains, NoTerrain };
