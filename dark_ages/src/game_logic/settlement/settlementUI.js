import React from 'react';
import Grid from '@mui/material/Grid';
import Checkbox from '@mui/material/Checkbox';
import { FormControlLabel, Tab, Tabs } from '@mui/material';
import UIBase from '../UIBase';
import { Variable, TrendingVariableComponent, VariableComponent, CumulatorComponent } from '../UIUtils';
import { ThemeContext } from '../theme';
import { EventComponent } from '../events';
import { DiplomacyComponent } from '../diplomacyUI';
import { BuildingComponent, ResourceBuilding, Roads } from './building';
import { MarketResourceComponent } from './market';
import { MilitaryComponent } from './militaryUI';
import { RationingComponent } from './rationing';
import { ResourceStorageComponent } from './resource';
import { TerrainComponent } from './terrain';

export class SettlementComponent extends UIBase {
    constructor(props) {
        super(props);
        this.settlement = props.settlement;
        this.addVariables([this.settlement.happiness, this.settlement.unemployed]);
        // Default to Production tab (index 0)
        this.state = { ...this.state, tab: 0 };
    }
    getAmount(event, direction, multiplier) {
        event.stopPropagation();
        let amount = 1;
        if (event.ctrlKey) {
            amount = 5;
        } else if (event.shiftKey) {
            amount = 10;
        }
        return amount*multiplier*direction;
    }
    addToBuilding(event, building, direction) {
        this.settlement.addWorkersToBuilding(building, this.getAmount(event, direction, 1));
    }
    addToBuildingSize(event, building, direction) {
        this.settlement.addToBuildingSize(building, direction);
    }
    upgradeBuilding(event, building, direction) {
        this.settlement.upgradeBuilding(building, direction);
    }
    addToRation(event, ration, direction) {
        this.settlement.addToDesiredRation(ration, this.getAmount(event, direction, 0.01));
    }
    buyFromMarket(event, marketResource, direction) {
        let amount = this.getAmount(event, direction, 0.01);
        if (amount > 0) {
            if (marketResource.buyProp.currentValue > 0 || marketResource.desiredSellProp.currentValue === 0) {
                marketResource.buyProp.setNewBaseValue(marketResource.buyProp.baseValue + amount, 'set by player');
            } else {
                marketResource.desiredSellProp.setNewBaseValue(marketResource.desiredSellProp.baseValue - amount, 'set by player');
            }
        } else {
            if (marketResource.desiredSellProp.currentValue > 0 || marketResource.buyProp.currentValue === 0) {
                marketResource.desiredSellProp.setNewBaseValue(marketResource.desiredSellProp.baseValue - amount, 'set by player');
            } else {
                marketResource.buyProp.setNewBaseValue(marketResource.buyProp.baseValue + amount, 'set by player');
            }
        }
    }
    /** Render the settlement header: name, leader, terrain, key stats, events */
    renderHeader() {
        const s = this.settlement;
        const theme = this.context;
        const c = theme ? theme.colors : null;
        const activeEvents = s.settlementEvents.filter(ev => ev.isActive());
        return <Grid item xs={12}>
            <span style={{ fontWeight: 'bold', fontSize: '1.1em' }}>{s.name}</span>
            {' · '}
            <span style={{ color: '#555', cursor: 'pointer' }} onClick={() => this.props.setSelected(s.leader)}>
                {s.leader.name}
            </span>
            {' · '}
            <TerrainComponent terrain={s.terrain} prefix={true} />
            {activeEvents.length > 0 && <div style={{ marginTop: '4px' }}>
                <div style={{
                    fontSize: '10px',
                    fontWeight: 'bold',
                    textTransform: 'uppercase',
                    letterSpacing: '0.07em',
                    color: c ? c.textMuted : '#aaa',
                    marginBottom: '2px',
                }}>Active Events</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                    {activeEvents.map((ev, i) =>
                        <span key={`${ev.name}_${i}`} style={{ fontSize: '1.05em', fontWeight: 'bold' }}>
                            <EventComponent event={ev}/>
                        </span>
                    )}
                </div>
            </div>}
        </Grid>;
    }
    /** Tab 0 — Production: key stats + buildings */
    /** Compact stats bar shown at the top of every tab — always bolded, support first */
    renderStatsBar() {
        const s = this.settlement;
        const theme = this.context;
        const c = theme ? theme.colors : null;
        const statStyle = { fontSize: '1.05em', color: c ? c.textPrimary : 'inherit' };
        const sepStyle = { color: c ? c.textMuted : '#aaa', margin: '0 8px' };
        const barStyle = {
            borderBottom: `1px solid ${c ? c.borderMid : '#ddd'}`,
            paddingBottom: '6px',
            marginBottom: '6px',
        };
        return <Grid item xs={12} style={barStyle}>
            <span style={statStyle}><VariableComponent showOwner={false} variable={s.support} description="Popular support = happiness + legitimacy + diplomacy effect − 1. Negative support accumulates rebellion pressure." /></span>
            <span style={sepStyle}>|</span>
            <span style={statStyle}><TrendingVariableComponent showOwner={false} variable={s.happiness} description="How content the population is. Affects productivity and rebellion risk." /></span>
            <span style={sepStyle}>|</span>
            <span style={statStyle}><TrendingVariableComponent showOwner={false} variable={s.health} description="Population health. Affects productivity and population growth." /></span>
            <span style={sepStyle}>|</span>
            <span style={statStyle}><VariableComponent showOwner={false} variable={s.generalProductivity} description="Multiplier applied to all building output." /></span>
        </Grid>;
    }
    renderProductionTab() {
        const s = this.settlement;
        const isPlayer = s.leader.isPlayer;
        const theme = this.context;
        const c = theme ? theme.colors : null;

        // Divider between stat groups
        const divider = <div style={{
            borderTop: `1px solid ${c ? c.borderLight : '#e0e0e0'}`,
            margin: '6px 0 4px',
        }} />;

        // Group label style
        const groupLabel = (text) => <div style={{
            fontSize: '10px',
            fontWeight: 'bold',
            textTransform: 'uppercase',
            letterSpacing: '0.07em',
            color: c ? c.textMuted : '#aaa',
            marginBottom: '2px',
            marginTop: '2px',
        }}>{text}</div>;

        return <Grid container justifyContent="center" alignItems="center" spacing={1}>
            <Grid item xs={12}>
                {/* Group 1: Population */}
                {groupLabel('Population')}
                <VariableComponent showOwner={false} variable={s.populationSizeExternal} description="Total number of people living in this settlement." /><br />
                <VariableComponent showOwner={false} variable={s.populationSizeChange} description="Rate of population change per tick. Values above 1 mean growth; below 1 mean decline." /><br />

                {divider}

                {/* Group 2: Jobs & Homes */}
                {groupLabel('Jobs & Homes')}
                <VariableComponent showOwner={false} variable={s.totalJobs.variable} description="Total job slots available across all buildings." /><br />
                <VariableComponent showOwner={false} variable={s.jobsTaken.variable} description="Number of job slots currently filled by workers." /><br />
                <VariableComponent showOwner={false} variable={s.unemployed} description="People without a job. Negative means more jobs than workers." /><br />
                <VariableComponent showOwner={false} variable={s.homeless} description="People without housing. Homelessness reduces happiness, health, and population growth." /><br />

                {divider}

                {/* Group 3: Legitimacy */}
                {groupLabel('Legitimacy')}
                <VariableComponent showOwner={false} variable={s.localLegitimacy} description="How much the population accepts the current leader. Contributes to popular support." /><br />
                <VariableComponent showOwner={false} variable={s.rebellionSupport} description="Instantaneous rebellion pressure this tick (positive = support is negative). Accumulates into total rebellion support." /><br />
                <CumulatorComponent showOwner={false} variable={s.totalRebellionSupport} description="Accumulated rebellion pressure. When this reaches 1, the settlement rebels and the leader is replaced." /><br />

                {divider}

                {/* Controls */}
                {Variable.logging && <><a href={s.logHref}>Calculation Log</a><br /></>}
                {isPlayer ? <FormControlLabel control={<Checkbox onChange={(e, value) => {
                    s.autoManageUnemployed = value;
                    if (s.autoManageUnemployed) s.adjustJobs();
                }}/>} label="Auto-assign unemployed" style={{maxHeight:'80%', minHeight:'80%'}}/> : null}
            </Grid>
            {/* §5 Diplomacy section — shown on NPC settlement view when game prop is available */}
            {!isPlayer && this.props.game && <DiplomacyComponent key={s.name} game={this.props.game} npcSettlement={s} />}
            <Grid item xs={12} style={{border:"1px solid grey", padding:"5px", textAlign:"center"}}>
                <Grid container spacing={3} justifyContent="center" alignItems="center" style={{textAlign:"center"}}>
                    {s.getBuildings().filter(b => b.unlocked).map((building, i) => {
                        const outputStorage = building instanceof ResourceBuilding
                            ? s.resourceStorages.find(rs => rs.resource === building.outputResource)
                            : null;
                        return <Grid item xs={4} key={building.name} style={{alignItems:"center", justifyContent:"center"}}>
                            {building instanceof ResourceBuilding
                                ? <BuildingComponent building={building}
                                    buildText={building.getBuildText(s.resourceStorages)}
                                    canBuild={building.canBuild(s.resourceStorages)}
                                    canDemolish={building.size.currentValue > 0}
                                    canAddWorkers={building.totalJobs.currentValue > 0 && s.unemployed.currentValue > 0}
                                    canRemoveWorkers={building.filledJobs.currentValue > 0}
                                    addWorkers={(e, direction) => this.addToBuilding(e, building, direction)}
                                    addToBuildingSize={(e, direction) => this.addToBuildingSize(e, building, direction)}
                                    canUpgrade={building.canUpgrade(s.resourceStorages)}
                                    canDowngrade={building.canDowngrade(s.resourceStorages)}
                                    isPlayerOwned={isPlayer}
                                    upgradeBuilding={(e, direction) => this.upgradeBuilding(e, building, direction)}
                                    upgradeText={building.getUpgradeText(s.resourceStorages, building)}
                                    outputStorage={outputStorage}
                                />
                                : <BuildingComponent building={building}
                                    buildText={building.getBuildText(s.resourceStorages)}
                                    canBuild={building.canBuild(s.resourceStorages)}
                                    canDemolish={building.size.currentValue > 0}
                                    addToBuildingSize={(e, direction) => this.addToBuildingSize(e, building, direction)}
                                    canUpgrade={building.canUpgrade(s.resourceStorages)}
                                    canDowngrade={building.canDowngrade(s.resourceStorages)}
                                    isPlayerOwned={isPlayer}
                                    upgradeBuilding={(e, direction) => this.upgradeBuilding(e, building, direction)}
                                    upgradeText={building.getUpgradeText(s.resourceStorages, building)}
                                />
                            }
                        </Grid>;
                    })}
                </Grid>
            </Grid>
            {/* Distribution section — merged below production */}
            {isPlayer && <>
                <Grid item xs={12} style={{borderTop: '1px solid #ccc', marginTop: '8px', paddingTop: '4px'}}>
                    <span style={{fontWeight:'bold', color:'#555'}}>Rationing</span>
                </Grid>
                {s.rationsDemanded.map((ration, i) =>
                    s.resourceBuildings.find(b => b.outputResource === s.rationResources[i] && b.unlocked)
                        ? <Grid item xs={4} key={s.rationResources[i].name} justifyContent="center" alignItems="center" style={{alignItems:"center", justifyContent:"center"}}>
                            <RationingComponent
                                resource={s.rationResources[i]}
                                demandedRation={ration}
                                recievedRation={s.rationsAchieved[i]}
                                idealRation={s.idealRations[i]}
                                addRations={(e, direction) => this.addToRation(e, ration, direction)}
                            />
                          </Grid>
                        : null
                )}
                <Grid item xs={12}><span style={{fontWeight:'bold', color:'#555'}}>Resources</span></Grid>
                {s.resourceStorages.filter(rs =>
                    rs.amount.currentValue !== 0 || s.resourceBuildings.find(b => b.outputResource === rs.resource && b.unlocked)
                ).map((rs, i) =>
                    <Grid item xs={4} key={rs.resource.name} justifyContent="center" alignItems="center" style={{alignItems:"center", justifyContent:"center"}}>
                        <ResourceStorageComponent resourceStorage={rs} />
                    </Grid>
                )}
            </>}
        </Grid>;
    }
    /** Tab 1 — Trading: market. Only shown when Roads building has size > 0 (tradeFactor > 0). */
    renderTradingTab() {
        const s = this.settlement;
        if (!s.leader.isPlayer) {
            return <Grid container spacing={1}><Grid item xs={12}><span style={{color:'#888'}}>Trading is managed by the NPC leader.</span></Grid></Grid>;
        }
        const roadsBuilding = s.getBuildingByName(Roads.name);
        if (!roadsBuilding || roadsBuilding.size.currentValue === 0) {
            return <Grid container spacing={1}><Grid item xs={12}><span style={{color:'#888'}}>Build Roads to unlock trading.</span></Grid></Grid>;
        }
        return <Grid container justifyContent="center" alignItems="center" spacing={1}>
            {s.market.marketResources.filter(mr =>
                s.resourceBuildings.find(b => b.outputResource === mr.resource && b.unlocked)
            ).map((mr, i) => {
                const resourceStorage = s.resourceStorages.find(rs => rs.resource === mr.resource);
                return <Grid item xs={4} key={mr.resource.name} justifyContent="center" alignItems="center" style={{alignItems:"center", justifyContent:"center"}}>
                    <MarketResourceComponent
                        marketResource={mr}
                        resourceStorage={resourceStorage}
                        buyFromMarket={(e, direction) => this.buyFromMarket(e, mr, direction)}
                    />
                </Grid>;
            })}
        </Grid>;
    }
    childRender() {
        this.settlement = this.props.settlement;
        const isPlayer = this.settlement.leader.isPlayer;
        const theme = this.context;
        const c = theme ? theme.colors : null;
        // Clamp tab to valid range (3 tabs: Production, Trading, Military)
        const tab = Math.min(this.state.tab || 0, 2);
        return <Grid container justifyContent="center" alignItems="center" style={{alignItems:"center", justifyContent:"center"}}>
            {/* Sticky settlement header: name/leader/terrain/events + stats bar + tabs.
                Sits below the sticky HUD block (HUD + warning banner + nav buttons).
                stickyHeaderHeight is measured from the actual DOM ref in GameUI and passed
                down via MainUI, so this always clears the sticky block exactly. */}
            <Grid item xs={12} style={{
                position: 'sticky',
                top: this.props.stickyHeaderHeight || 165,
                zIndex: 90,
                backgroundColor: c ? c.contentBg : '#fff',
                padding: '4px 8px 2px',
            }}>
                {this.renderHeader()}
                {this.renderStatsBar()}
                <Tabs
                    value={tab}
                    onChange={(e, newVal) => this.setState({ tab: newVal })}
                    variant="fullWidth"
                    textColor="inherit"
                    sx={{ borderBottom: '1px solid #ccc', minHeight: '36px' }}
                >
                    <Tab label="Production" sx={{ minHeight: '36px', fontSize: '0.8rem', padding: '6px 8px' }} />
                    <Tab label="Trading" disabled={!isPlayer} sx={{ minHeight: '36px', fontSize: '0.8rem', padding: '6px 8px' }} />
                    <Tab label="Military" sx={{ minHeight: '36px', fontSize: '0.8rem', padding: '6px 8px' }} />
                </Tabs>
            </Grid>
            <Grid item xs={12} style={{ paddingTop: '8px' }}>
                {tab === 0 && this.renderProductionTab()}
                {tab === 1 && this.renderTradingTab()}
                {tab === 2 && <MilitaryComponent settlement={this.settlement} />}
            </Grid>
        </Grid>;
    }
}
SettlementComponent.contextType = ThemeContext;
