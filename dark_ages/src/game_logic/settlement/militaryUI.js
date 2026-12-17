import React from 'react';
import Grid from '@mui/material/Grid';
import { VariableComponent } from '../UIUtils';
import { MilitaryUnits } from './military';
import { Resources } from './resource';

/** Military tab: weapon stockpiles, unit conversion, army strength */
export class MilitaryComponent extends React.Component {
    render() {
        const s = this.props.settlement;
        const isPlayer = s.leader.isPlayer;

        // Weapon stockpile resources
        const weaponResources = [
            Resources.stoneWeaponry,
            Resources.ironWeaponry,
            Resources.steelWeaponry,
            Resources.bows,
        ];

        // All unit types grouped by weapon source
        const unitGroups = [
            { label: 'Stone Weapon Soldiers', units: [Resources.stoneSpears] },
            { label: 'Iron Weapon Soldiers',  units: [Resources.ironSpears,  Resources.ironSwords]  },
            { label: 'Steel Weapon Soldiers', units: [Resources.steelSpears, Resources.steelShortSwords, Resources.steelLongSwords] },
            { label: 'Bow Soldiers',          units: [Resources.shortbowmen, Resources.warbowmen, Resources.longbowmen] },
        ];

        const getStorage = (resource) => s.resourceStorages.find(rs => rs.resource === resource);

        // Build grouped army strength summary: group units with same attack value together
        // e.g. "10×1.5 from iron spearmen, 3×0.7 from bowmen"
        const armyGroups = [];
        const allUnitResources = [
            ...unitGroups.flatMap(g => g.units),
        ];
        allUnitResources.forEach(unitResource => {
            const storage = getStorage(unitResource);
            const count = storage ? Math.floor(storage.amount.currentValue) : 0;
            if (count <= 0) return;
            const atk = MilitaryUnits.attackValues[unitResource.name];
            if (!atk) return;
            // Find existing group with same attack value
            const existing = armyGroups.find(g => g.atk === atk);
            if (existing) {
                existing.count += count;
                existing.names.push(unitResource.name);
            } else {
                armyGroups.push({ atk, count, names: [unitResource.name] });
            }
        });
        const armyStrengthSummary = armyGroups.length > 0
            ? armyGroups.map(g => `${g.count}×${g.atk} from ${g.names.join(' & ')}`).join(', ')
            : 'No soldiers';

        return <Grid container justifyContent="center" alignItems="flex-start" spacing={1} style={{ padding: '4px' }}>
            {/* Army strength */}
            <Grid item xs={12}>
                <span style={{ fontWeight: 'bold', color: '#555' }}>Army</span><br />
                <VariableComponent showOwner={false} variable={s.armyStrength} /><br />
                <span style={{ fontSize: '0.75rem', color: '#666' }}>{armyStrengthSummary}</span><br />
                <VariableComponent showOwner={false} variable={s.soldiers} description="There can't be more soldiers than people." />
            </Grid>

            {/* Weapon stockpiles */}
            <Grid item xs={12}>
                <span style={{ fontWeight: 'bold', color: '#555' }}>Weapon stockpiles</span>
            </Grid>
            {weaponResources.map(wr => {
                const storage = getStorage(wr);
                if (!storage) return null;
                return <Grid item xs={3} key={wr.name} style={{ textAlign: 'center' }}>
                    <span style={{ fontSize: '0.75rem', color: '#555' }}>{wr.name.replace(/\b\w/g, c => c.toUpperCase())}</span><br />
                    <span style={{ fontWeight: 'bold' }}>{Math.floor(storage.amount.currentValue)}</span>
                </Grid>;
            })}

            {/* Unit conversion */}
            {isPlayer && <Grid item xs={12}>
                <span style={{ fontWeight: 'bold', color: '#555' }}>Soldiers</span>
            </Grid>}
            {isPlayer && unitGroups.map(group => {
                const anyUnit = group.units.some(u => {
                    const weaponCost = MilitaryUnits.weaponCosts[u.name];
                    if (!weaponCost) return false;
                    const weaponStorage = getStorage(Resources[weaponCost.resourceName]);
                    return weaponStorage && weaponStorage.amount.currentValue >= weaponCost.amount;
                });
                const anyArmed = group.units.some(u => {
                    const st = getStorage(u);
                    return st && st.amount.currentValue > 0;
                });
                if (!anyUnit && !anyArmed) return null;
                return <Grid item xs={12} key={group.label}>
                    <span style={{ fontSize: '0.75rem', color: '#888' }}>{group.label}</span>
                    <Grid container spacing={1}>
                        {group.units.map(unitResource => {
                            const unitStorage = getStorage(unitResource);
                            if (!unitStorage) return null;
                            const weaponCost = MilitaryUnits.weaponCosts[unitResource.name];
                            const weaponStorage = weaponCost ? getStorage(Resources[weaponCost.resourceName]) : null;
                            const peopleLeft = s.populationSizeExternal.currentValue - s.soldiers.currentValue;
                            const canArm = peopleLeft >= 1 && weaponStorage && weaponStorage.amount.currentValue >= weaponCost.amount;
                            const canArm5 = peopleLeft >= 5 && weaponStorage && weaponStorage.amount.currentValue >= 5*weaponCost.amount;
                            const armed = Math.floor(unitStorage.amount.currentValue);
                            const attackVal = MilitaryUnits.attackValues[unitResource.name];
                            return <Grid item xs={4} key={unitResource.name} style={{ textAlign: 'center', fontSize: '0.75rem' }}>
                                <span style={{ color: '#333' }}>{unitResource.name.replace(/\b\w/g, c => c.toUpperCase())}</span><br />
                                <span style={{ color: '#888' }}>atk {attackVal} · cost {weaponCost ? weaponCost.amount : '?'}</span><br />
                                <span style={{ fontWeight: 'bold' }}>{armed} armed</span><br />
                                <button
                                    disabled={!canArm}
                                    style={{ fontSize: '0.7rem', padding: '1px 6px', marginRight: '2px', cursor: canArm ? 'pointer' : 'not-allowed', opacity: canArm ? 1 : 0.4 }}
                                    onClick={() => { s.armSoldiers(unitResource, 1); this.forceUpdate(); }}
                                >+1</button>
                                <button
                                    disabled={!canArm5}
                                    style={{ fontSize: '0.7rem', padding: '1px 6px', marginRight: '2px', cursor: canArm5 ? 'pointer' : 'not-allowed', opacity: canArm5 ? 1 : 0.4 }}
                                    onClick={() => { s.armSoldiers(unitResource, 5); this.forceUpdate(); }}
                                >+5</button>
                                <button
                                    disabled={armed <= 0}
                                    style={{ fontSize: '0.7rem', padding: '1px 6px', cursor: armed > 0 ? 'pointer' : 'not-allowed', opacity: armed > 0 ? 1 : 0.4 }}
                                    onClick={() => { s.disarmSoldiers(unitResource, 1); this.forceUpdate(); }}
                                >-1</button>
                            </Grid>;
                        })}
                    </Grid>
                </Grid>;
            })}

            {/* Active bandit threat */}
            {s.settlementEvents.filter(ev => ev.name === 'bandit raid' && ev.isActive()).length > 0 && (
                <Grid item xs={12}>
                    <span style={{ color: 'red', fontWeight: 'bold' }}>⚔ Bandit raid in progress!</span>
                </Grid>
            )}
        </Grid>;
    }
}
