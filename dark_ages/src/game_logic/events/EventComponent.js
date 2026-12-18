import React from "react";
import { Button } from "@mui/material";
import { DraggableModal } from "../DraggableModal";
import { Logger } from "../logger";
import { playerActions } from "../playerActions";
import UIBase from "../UIBase";
import { CustomTooltip, titleCase } from "../utils";
import { BattleUI } from "./BattleUI";
import { RaidReport, TextWithVariables, TributeReport } from "./RaidReport";

/** Lines of text, or { text, vars } for a line with numbers that have tooltips */
const Lines = ({ lines }) => lines.map((line, i) => <span key={i}>{line.vars ? <TextWithVariables {...line} /> : line}<br /></span>);

/** The name of an active event. Clicking on it opens a pop-up with the choices, which also opens by itself when the event happens. */
export class EventComponent extends UIBase {
    constructor(props) {
        super(props);
        this.addVariables([props.event.timer]);
        this.lastAutoOpened = null; // The day of the event that the pop-up last opened for by itself
    }
    setModalOpen(modalOpen) {
        this.setState({ modalOpen });
        if (modalOpen) {
            this.props.event.read = true;
        }
    }
    childRender() {
        const { game, event } = this.props;
        if (event.isActive() && !event.read && event.lastTriggered !== this.lastAutoOpened && !this.state.modalOpen) {
            this.lastAutoOpened = event.lastTriggered;
            setTimeout(() => this.setModalOpen(true), 0); // Not allowed to change the state during a render
        }
        const { battle, tributePaid, raidSummary } = event.occurrence; // Only a bandit raid has these
        if (battle) {
            return <BattleUI game={game} event={event} onChange={() => this.forceUpdate()} />; // Until the player closes the battle report
        }
        const tooltipStyle = { textAlign: 'center', alignItems: "center", justifyContent: "center" };
        return <div>
            <CustomTooltip items={event.getText()} style={{ ...tooltipStyle, color: event.read ? "black" : "red" }}>
                <span onClick={() => { Logger.setInspect(event); this.setModalOpen(true); }}>{titleCase(event.name)}</span>
            </CustomTooltip>
            {this.state.modalOpen && <DraggableModal title={`Event: ${event.name}`} width={600} minWidth={320} minHeight={200}
                onClose={() => this.setModalOpen(false)}>
                <div><Lines lines={event.getText({ withVariables: true })} /></div>
                <br />
                {event.getEventChoices().map((choice, i) => {
                    const { allowed, reason } = playerActions.chooseForEvent.can(game, { event, choice: choice.name });
                    // A disabled button gets no mouse events, so the span is what shows the tooltip
                    return <div key={i}><CustomTooltip items={[...choice.getText(), ...(reason ? [reason] : [])]} style={tooltipStyle}>
                        <span><Button variant='outlined' disabled={!allowed} onClick={() => { playerActions.chooseForEvent.do(game, { event, choice: choice.name }); this.forceUpdate(); }}>{choice.name}</Button></span>
                    </CustomTooltip></div>;
                })}
                <br />
                {event.appliedChoice && <div>You chose to: <Lines lines={event.appliedChoice.getText()} /></div>}
                {tributePaid !== undefined && <TributeReport gold={tributePaid} />}
                {raidSummary && <RaidReport raid={raidSummary} />}
                <Button variant='outlined' onClick={() => this.setModalOpen(false)}>Close</Button>
            </DraggableModal>}
        </div>;
    }
}
