import React from "react";
import { VariableComponent } from "../UIUtils";

/** Replaces each {key} in the text by the Variable vars[key], so that the player can hover over the numbers (see fillInVariables). */
export function TextWithVariables({ text, vars = {} }) {
    return text.split(/(\{\w+\})/g).map((part, i) => {
        const variable = vars[part.slice(1, -1)];
        return variable ? <VariableComponent key={i} variable={variable} showName={false} showOwner={false} style={{ display: 'inline' }} />
            : <span key={i}>{part}</span>;
    });
}

/** A coloured box, for what happened in a raid or battle. */
export const ReportPanel = ({ title, background, border, color, children }) =>
    <div style={{ backgroundColor: background, border: `1px solid ${border}`, borderRadius: '4px', padding: '8px 12px', margin: '10px 0', fontSize: '13px', color }}>
        {title && <div style={{ fontWeight: 'bold', marginBottom: '6px' }}>{title}</div>}
        {children}
    </div>;

export const TributeReport = ({ gold }) =>
    <ReportPanel title="💰 Tribute paid" background="#fff8f0" border="#e0c8a0" color="#7a3800">
        {gold} gold paid. The bandits leave without attacking.
    </ReportPanel>;

export const RaidReport = ({ raid: { civilianDeaths, buildingsDestroyed } }) =>
    <ReportPanel title="🔥 The bandits ransacked the settlement" background="#fdf0f0" border="#e0a0a0" color="#7a3800">
        <div style={{ marginBottom: '4px', color: '#c62828' }}>⚰ {civilianDeaths} civilians killed</div>
        <div style={{ marginBottom: '4px', color: '#555' }}>📦 All goods and weapons looted</div>
        {buildingsDestroyed.length > 0 ? <div>🏚 Buildings: {buildingsDestroyed.join(', ')}</div>
            : <div style={{ color: '#888' }}>No buildings destroyed</div>}
    </ReportPanel>;
