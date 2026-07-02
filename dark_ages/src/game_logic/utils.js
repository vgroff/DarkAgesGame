import { styled } from '@mui/material/styles';
import Tooltip, { tooltipClasses } from '@mui/material/Tooltip';
import React from 'react';
import { Variable, VariableComponent } from "./variable/variable";

export function titleCase(str) {
    return str[0].toUpperCase() + str.substring(1);
}

export function roundNumber(number, dp = 3) {
    if (number === undefined || number === null || isNaN(number)) {
        console.warn('roundNumber called with invalid value:', number);
        return 0;
    }
    return parseFloat(number.toFixed(dp));
}

export function percentagize(amount) {
    return `${roundNumber((amount - 1)*100, 1)}`
}

export function randomRange(low, high) {
    return low + (high - low) * Math.random();
}

// ── Tooltip depth context ──────────────────────────────────────────────────────
// Tracks how many tooltip layers deep we are. Depth 0 = top-level tooltip
// (opens downward, same behaviour as before). Depth ≥ 1 = nested tooltip
// (opens rightward, no repositioning so it never stutters).
export const TooltipDepthContext = React.createContext(0);

// ── Shared tooltip styles (applied at all depths) ─────────────────────────────
const StyledTooltipBase = styled(({ className, ...props }) => (
    <Tooltip {...props} classes={{ popper: className }} />
))(({ theme }) => ({
    [`& .${tooltipClasses.tooltip}`]: {
        backgroundColor: '#ffffff',
        color: '#333333',
        maxWidth: 560,
        // minWidth ensures the tooltip is never squeezed to the width of a small anchor element.
        // Without this, a tooltip on a short number like "0.82" would be only ~30px wide.
        minWidth: '220px',
        // Override MUI typography — use explicit px so it matches the tutorial demo exactly
        fontSize: '13px',
        fontFamily: '"Segoe UI", system-ui, -apple-system, sans-serif',
        fontWeight: 400,
        lineHeight: 1.7,
        border: '1px solid #c8c8d0',
        borderRadius: '4px',
        boxShadow: '0 2px 8px rgba(0,0,0,0.18)',
        textAlign: 'right',
        padding: '8px 12px',
    },
    [`& .${tooltipClasses.arrow}`]: {
        color: '#ffffff',
        '&::before': {
            border: '1px solid #c8c8d0',
        },
    },
}));

/**
 * HTMLTooltip — depth-aware tooltip component.
 *
 * All depths: placement is chosen manually at open time by measuring the
 * anchor element's position. If the anchor's right edge is in the right half
 * of the viewport (> 50% of window.innerWidth), the tooltip opens to the
 * left ("left-start"); otherwise it opens to the right ("right-start") for
 * nested tooltips, or bottom (default) for top-level. All MUI repositioning
 * modifiers (flip, preventOverflow) are disabled — we handle placement
 * ourselves to avoid the recalculate loop that flip causes near viewport edges.
 *
 * Depth 0 (top-level): default placement "bottom-start", switches to
 * "left-start" when anchor is in the right half of the viewport.
 * Renders via portal (no disablePortal) for correct z-index.
 *
 * Depth ≥ 1 (nested): default placement "right-start", switches to
 * "left-start" when anchor is in the right half of the viewport.
 * disablePortal keeps it inline (no flash-to-origin).
 *
 * The tooltip's `title` content is automatically wrapped in a
 * TooltipDepthContext.Provider that increments the depth, so any HTMLTooltip
 * rendered inside the title will know it is nested.
 */
export const HTMLTooltip = (props) => {
    const { children: propChildren, title, onOpen: propOnOpen, PopperProps: propPopperProps, ...restProps } = props;
    const depth = React.useContext(TooltipDepthContext);
    const isNested = depth > 0;
    const anchorRef = React.useRef(null);
    const [openLeft, setOpenLeft] = React.useState(false);

    // Wrap the title content in a depth-incrementing provider so nested
    // tooltips know they are inside another tooltip.
    const wrappedTitle = title
        ? <TooltipDepthContext.Provider value={depth + 1}>{title}</TooltipDepthContext.Provider>
        : title;

    // On open, measure the anchor element and decide whether to open left.
    // We check if the anchor's right edge is past 50% of the viewport width.
    const handleOpen = React.useCallback((e) => {
        if (anchorRef.current) {
            const rect = anchorRef.current.getBoundingClientRect();
            setOpenLeft(rect.right > window.innerWidth * 0.5);
        }
        if (propOnOpen) propOnOpen(e);
    }, [propOnOpen]);

    // Choose placement: left-start when anchor is in right half, otherwise
    // right-start (nested) or bottom-start (top-level).
    const placement = openLeft ? 'left-start' : (isNested ? 'right-start' : 'bottom-start');

    const popperModifiers = [
        { name: 'computeStyles', options: { adaptive: false } },
        { name: 'flip', enabled: false },
        { name: 'preventOverflow', enabled: false },
    ];

    // Wrap children in a span with a ref so we can measure the anchor position.
    // display:contents makes the span invisible to layout — it acts as if it
    // isn't there, so the child's own layout is unaffected.
    const wrappedChildren = propChildren
        ? <span ref={anchorRef} style={{ display: 'contents' }}>{propChildren}</span>
        : propChildren;

    if (isNested) {
        return (
            <StyledTooltipBase
                placement={placement}
                {...restProps}
                title={wrappedTitle}
                onOpen={handleOpen}
                PopperProps={{
                    disablePortal: true,
                    modifiers: popperModifiers,
                    ...propPopperProps,
                }}
                TransitionProps={{ timeout: 0 }}
                enterDelay={0}
                enterNextDelay={0}
                leaveDelay={0}
            >
                {wrappedChildren}
            </StyledTooltipBase>
        );
    } else {
        return (
            <StyledTooltipBase
                placement={placement}
                {...restProps}
                title={wrappedTitle}
                onOpen={handleOpen}
                PopperProps={{
                    modifiers: popperModifiers,
                    ...propPopperProps,
                }}
                TransitionProps={{ timeout: 0 }}
                enterDelay={0}
                enterNextDelay={0}
                leaveDelay={0}
            >
                {wrappedChildren}
            </StyledTooltipBase>
        );
    }
};

export const CustomTooltip = (props) => {
    return <HTMLTooltip {...props} title={
        props.items.map((item, i) => {
            if (item instanceof Variable) {
                return <span key={i}><VariableComponent variable={item}/><br /></span>
            } else if (typeof(item) === 'string') {
                return <span key={i} style={{fontStyle: 'italics'}}>{item}<br /></span>
            } else if (item.text) {
                return <span key={i} style={item.style}>{item.text}</span>
            } else {
                throw Error('what');
            }
        })
    }>
    </HTMLTooltip>
}