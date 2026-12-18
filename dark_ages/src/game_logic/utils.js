import { styled } from '@mui/material/styles';
import Tooltip, { tooltipClasses } from '@mui/material/Tooltip';
import React from 'react';
import { Variable, VariableComponent } from "./variable/variable";

export function titleCase(str) {
    return str[0].toUpperCase() + str.substring(1);
}

/** "Farm's", "Dirt Paths'": of the name that the player sees (a building's displayName follows its upgrades) */
export function possessive(owner) {
    const name = owner.displayName || owner.name;
    return name.endsWith('s') ? `${name}'` : `${name}'s`;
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

/**
 * The text of an effect: "Increase productivity by 15%", or "Decrease ..." when it is negative.
 * @param isFactor whether `amount` multiplies (1.15 is 15% more) or is added
 */
export function describeChange(what, amount, isFactor = true) {
    const change = isFactor ? amount - 1 : amount;
    const size = isFactor ? `${roundNumber(Math.abs(change) * 100, 1)}%` : `${roundNumber(Math.abs(change), 2)}`;
    return `${change < 0 ? 'Decrease' : 'Increase'} ${what} by ${size}`;
}

export function randomRange(low, high) {
    return low + (high - low) * Math.random();
}

// ── Tooltip depth context ──────────────────────────────────────────────────────
// Tracks how many tooltip layers deep we are. Depth 0 = top-level tooltip
// (opens downward, same behaviour as before). Depth ≥ 1 = nested tooltip
// (opens rightward, no repositioning so it never stutters).
export const TooltipDepthContext = React.createContext(0);

// ── Pin parent context ─────────────────────────────────────────────────────────
// Each HTMLTooltip provides a callback via this context. When a nested tooltip
// is pinned, it calls this callback to pin its parent. The parent in turn calls
// its own parent's callback, propagating the pin up the entire chain.
// Default is a no-op (top-level tooltips have no parent to pin).
export const PinParentContext = React.createContext(() => {});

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
 * All depths: placement is chosen manually on mouseenter (before MUI opens the
 * tooltip) by measuring the anchor element's position. If the anchor's right
 * edge is past 2/3 of window.innerWidth (rightmost third of screen), the
 * tooltip opens to "left-start"; otherwise "right-start" (nested) or
 * "bottom-start" (top-level). All MUI repositioning modifiers (flip,
 * preventOverflow, adaptive) are disabled — we handle placement ourselves.
 *
 * Hysteresis: placement is only updated while the tooltip is closed. Once open,
 * the placement is locked until the tooltip closes — prevents side-to-side
 * jitter when the anchor is near the threshold.
 *
 * Pin feature: a 📌 icon in the top-right of the tooltip content lets the
 * player pin the tooltip open. When pinned, the tooltip stays visible even
 * after mousing away. Clicking the pin again, or clicking anywhere outside
 * the tooltip, unpins it.
 *
 * Depth 0 (top-level): default "bottom-start". Renders via portal for z-index.
 * Depth ≥ 1 (nested): default "right-start". disablePortal keeps it inline.
 *
 * The title content is wrapped in TooltipDepthContext.Provider(depth+1) so
 * nested tooltips know their depth automatically.
 */
export const HTMLTooltip = (props) => {
    const { children: propChildren, title, onOpen: propOnOpen, onClose: propOnClose, PopperProps: propPopperProps, pinOnClick, ...restProps } = props;
    const depth = React.useContext(TooltipDepthContext);
    const isNested = depth > 0;

    // pinParent: callback provided by the parent HTMLTooltip. Calling it pins the parent
    // (and transitively all ancestors). Used when a child tooltip is pinned.
    const pinParent = React.useContext(PinParentContext);

    // openLeftRef: placement decision. isOpenRef: true while tooltip is visible.
    // Placement only updated while closed (hysteresis — prevents threshold jitter).
    const openLeftRef = React.useRef(false);
    const isOpenRef   = React.useRef(false);

    // pinned: when true, tooltip stays open regardless of hover state.
    const [pinned, setPinned] = React.useState(false);
    // mountKey: incremented on unpin to remount the MUI Tooltip with fresh internal state.
    // MUI's Tooltip tracks its own open state internally; when we remove open={true} after
    // unpinning, MUI's internal state is still "open" and won't close until the next
    // mouseleave. Remounting resets MUI's internal state to closed.
    const [mountKey, setMountKey] = React.useState(0);
    const tooltipContentRef = React.useRef(null);

    const doPin = React.useCallback(() => {
        setPinned(true);
        pinParent(); // propagate pin up to parent tooltips
    }, [pinParent]);

    const doUnpin = React.useCallback(() => {
        setPinned(false);
        setMountKey(k => k + 1); // remount MUI Tooltip to reset its internal open state
    }, []);

    // When pinned, listen for clicks outside the tooltip to unpin.
    React.useEffect(() => {
        if (!pinned) return;
        const handleDocClick = (e) => {
            // If the click is inside the tooltip content, don't unpin.
            if (tooltipContentRef.current && tooltipContentRef.current.contains(e.target)) return;
            doUnpin();
        };
        // Use capture phase so we catch clicks before they bubble up.
        document.addEventListener('mousedown', handleDocClick, true);
        return () => document.removeEventListener('mousedown', handleDocClick, true);
    }, [pinned, doUnpin]);

    // Wrap the title content in a depth-incrementing provider + pin button.
    // Also provide PinParentContext so nested tooltips can call doPin to pin this tooltip.
    const wrappedTitle = title ? (
        <PinParentContext.Provider value={doPin}>
        <TooltipDepthContext.Provider value={depth + 1}>
            <div ref={tooltipContentRef} style={{ position: 'relative' }}>
                {/* Pin button — top-right corner of tooltip */}
                <button
                    onMouseDown={(e) => {
                        // Stop propagation so the document mousedown listener
                        // (which unpins on outside clicks) doesn't fire.
                        e.stopPropagation();
                    }}
                    onClick={(e) => {
                        e.stopPropagation();
                        if (pinned) {
                            doUnpin();
                        } else {
                            doPin();
                        }
                    }}
                    title={pinned ? 'Unpin tooltip' : 'Pin tooltip open'}
                    style={{
                        position: 'absolute',
                        top: '-4px',
                        right: '-8px',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: '12px',
                        lineHeight: 1,
                        padding: '2px 3px',
                        opacity: pinned ? 1 : 0.35,
                        color: pinned ? '#8b6914' : '#888',
                        transition: 'opacity 0.15s',
                        userSelect: 'none',
                    }}
                    onMouseEnter={e => { e.currentTarget.style.opacity = '1'; }}
                    onMouseLeave={e => { e.currentTarget.style.opacity = pinned ? '1' : '0.35'; }}
                >
                    📌
                </button>
                {title}
            </div>
        </TooltipDepthContext.Provider>
        </PinParentContext.Provider>
    ) : title;

    // On mouseenter, measure anchor and decide placement (only while closed).
    const handleMouseEnter = React.useCallback((e) => {
        if (!isOpenRef.current && e && e.currentTarget) {
            const rect = e.currentTarget.getBoundingClientRect();
            openLeftRef.current = rect.right > window.innerWidth * (2 / 3);
        }
    }, []);

    const handleOpen = React.useCallback((e) => {
        isOpenRef.current = true;
        if (propOnOpen) propOnOpen(e);
    }, [propOnOpen]);

    const handleClose = React.useCallback((e) => {
        // Don't close if pinned — MUI calls onClose on mouseleave, but we
        // override open={true} when pinned so the tooltip stays visible.
        isOpenRef.current = pinned; // stays "open" in our tracking if pinned
        if (!pinned && propOnClose) propOnClose(e);
    }, [pinned, propOnClose]);

    // Choose placement.
    const placement = openLeftRef.current ? 'left-start' : (isNested ? 'right-start' : 'bottom-start');

    const popperModifiers = [
        { name: 'computeStyles', options: { adaptive: false } },
        { name: 'flip', enabled: false },
        { name: 'preventOverflow', enabled: false },
    ];

    // Clone children to inject onMouseEnter for placement measurement,
    // and onClick to pin the tooltip when pinOnClick prop is set.
    const wrappedChildren = propChildren
        ? React.cloneElement(React.Children.only(propChildren), {
            onMouseEnter: (e) => {
                handleMouseEnter(e);
                if (propChildren.props.onMouseEnter) propChildren.props.onMouseEnter(e);
            },
            ...(pinOnClick ? {
                onClick: (e) => {
                    doPin();
                    if (propChildren.props.onClick) propChildren.props.onClick(e);
                }
            } : {})
          })
        : propChildren;

    // Shared extra props when pinned: take full control of open state.
    const pinnedProps = pinned ? {
        open: true,
        disableHoverListener: true,
        disableFocusListener: true,
        disableTouchListener: true,
    } : {};

    if (isNested) {
        return (
            <StyledTooltipBase
                key={mountKey}
                placement={placement}
                {...restProps}
                {...pinnedProps}
                title={wrappedTitle}
                onOpen={handleOpen}
                onClose={handleClose}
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
                key={mountKey}
                placement={placement}
                {...restProps}
                {...pinnedProps}
                title={wrappedTitle}
                onOpen={handleOpen}
                onClose={handleClose}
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
            } else if (item.variable instanceof Variable) { // { variable, label }: a Variable with a shorter name, see VariableComponent
                return <span key={i}><VariableComponent variable={item.variable} label={item.label}/><br /></span>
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
