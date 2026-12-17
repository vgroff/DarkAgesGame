import React from "react";
import { Box, Modal, Typography } from "@mui/material";

/**
 * A pop-up that can be dragged by its title bar, and resized from its corner.
 * It starts in the middle again every time it is mounted. `onClose` is for clicking outside it or pressing escape.
 */
export class DraggableModal extends React.Component {
    constructor(props) {
        super(props);
        this.state = { x: 0, y: 0 }; // Offset from the middle of the screen
        this.dragStart = null;
        this.onMouseMove = this.onMouseMove.bind(this);
        this.stopDragging = this.stopDragging.bind(this);
    }
    startDragging(e) {
        e.preventDefault();
        this.dragStart = { x: e.clientX - this.state.x, y: e.clientY - this.state.y };
        window.addEventListener('mousemove', this.onMouseMove);
        window.addEventListener('mouseup', this.stopDragging);
    }
    onMouseMove(e) {
        this.setState({ x: e.clientX - this.dragStart.x, y: e.clientY - this.dragStart.y });
    }
    stopDragging() {
        window.removeEventListener('mousemove', this.onMouseMove);
        window.removeEventListener('mouseup', this.stopDragging);
    }
    componentWillUnmount() {
        this.stopDragging();
    }
    render() {
        const { title, width, minWidth, minHeight, onClose, children } = this.props;
        return <Modal open onClose={onClose} aria-labelledby="modal-title">
            <Box style={{ top: `calc(50% + ${this.state.y}px)`, left: `calc(50% + ${this.state.x}px)` }} sx={{
                position: 'absolute', transform: 'translate(-50%, -50%)', width, minWidth, minHeight, bgcolor: 'background.paper',
                border: '2px solid #000', boxShadow: 24, resize: 'both', overflow: 'auto' }}>
                <div onMouseDown={e => this.startDragging(e)} style={{ cursor: 'move', padding: '16px 20px 12px 20px',
                    userSelect: 'none', borderBottom: '1px solid #e0e0e0',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Typography id="modal-title" variant="h6" component="h2" style={{ margin: 0 }}>{title}</Typography>
                    <span style={{ fontSize: '11px', color: '#aaa', marginLeft: '8px' }}>drag · resize from corner</span>
                </div>
                <div style={{ padding: '16px 20px 20px 20px' }}>{children}</div>
            </Box>
        </Modal>;
    }
}
