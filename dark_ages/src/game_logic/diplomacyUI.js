import React from 'react';
import Grid from '@mui/material/Grid';
import { Modal, Box, Typography } from '@mui/material';
import { MAX_TRADE_AGREEMENTS, MAX_TRADE_AMOUNT, getTradeGoods, getTradeWarning, playerActions } from './playerActions';
import { judgeTrade, getTradeTerms } from './diplomacy';
import { VariableComponent } from './UIUtils';

/**
 * §5 Diplomacy section — shown in NPC settlement Production tab.
 * Allows player to propose resource trade deals with the NPC settlement.
 * The rules are in playerActions.js.
 */
export class DiplomacyComponent extends React.Component {
    state = {};
    render() {
        const { game, npcSettlement } = this.props;
        const playerSettlement = game.settlements.find(s => s.leader.isPlayer);
        if (!playerSettlement) return null;

        const activeAgreements = (game.tradeAgreements || []).filter(a => a.active);
        const atCap = activeAgreements.length >= MAX_TRADE_AGREEMENTS;

        const playerResources = getTradeGoods(playerSettlement);
        const npcResources = getTradeGoods(npcSettlement);

        const tradeModalOpen = this.state.tradeModalOpen || false;
        const tradeOffer = this.state.tradeOffer || { offerResource: null, offerAmount: 5, requestResource: null, requestAmount: 5 };
        // The NPC judges the offer here, not while rendering: that would change Variables that are being shown
        const setOffer = change => {
            const offer = { ...tradeOffer, ...change };
            const warning = offer.offerResource && offer.requestResource ? getTradeWarning(game, offer) : null; // Also judges it for you
            if (offer.offerResource && offer.requestResource) judgeTrade(npcSettlement, { ...offer, proposer: playerSettlement });
            this.setState({ tradeOffer: offer, warning });
        };
        const { worth, cost } = getTradeTerms(npcSettlement);
        const own = getTradeTerms(playerSettlement); // What you get and give, at your own middle prices: see getTradeWarning()

        const isComplete = tradeOffer.offerResource && tradeOffer.requestResource;
        const { allowed: canPropose, reason } = playerActions.proposeTrade.can(game, { settlement: npcSettlement, ...tradeOffer });
        const proposeTrade = () => {
            playerActions.proposeTrade.do(game, { settlement: npcSettlement, ...tradeOffer });
            this.setState({ tradeModalOpen: false });
        };

        return <Grid item xs={12} style={{ borderTop: '1px solid #ccc', paddingTop: '8px', marginTop: '8px' }}>
            <span style={{ fontWeight: 'bold', color: '#555' }}>Diplomacy</span><br />
            {activeAgreements.length === 0
                ? <span style={{ color: '#888', fontSize: '0.8rem' }}>No active trade agreements.</span>
                : activeAgreements.map((a, i) => (
                    <div key={i} style={{ fontSize: '0.8rem', marginBottom: '2px' }}>
                        📦 {a.fromAmount} {a.fromResource.name}/yr → {a.toAmount} {a.toResource.name}/yr · next delivery: {game.gameClock.timeTranslator(a.getNextExchangeDay()).text}
                        <button style={{ marginLeft: '6px', fontSize: '0.7rem' }} onClick={() => { playerActions.cancelTrade.do(game, { agreement: a }); this.forceUpdate(); }}>Cancel</button>
                    </div>
                ))
            }
            <br />
            <button
                disabled={atCap}
                style={{ fontSize: '0.75rem', padding: '2px 8px', cursor: atCap ? 'not-allowed' : 'pointer', opacity: atCap ? 0.5 : 1 }}
                onClick={() => { setOffer({}); this.setState({ tradeModalOpen: true }); }}
            >
                {atCap ? `Trade cap reached (${MAX_TRADE_AGREEMENTS}/${MAX_TRADE_AGREEMENTS})` : 'Propose Trade'}
            </button>

            {/* Trade proposal modal */}
            <Modal open={tradeModalOpen} onClose={() => this.setState({ tradeModalOpen: false })}>
                <Box sx={{
                    position: 'absolute', top: '50%', left: '50%',
                    transform: 'translate(-50%, -50%)',
                    width: 480, bgcolor: 'background.paper',
                    border: '2px solid #000', boxShadow: 24, p: 3
                }}>
                    <Typography variant="h6" sx={{ mb: 1 }}>Propose Trade with {npcSettlement.name}</Typography>
                    <Typography variant="body2" sx={{ mb: 2, color: '#666' }}>
                        The NPC accepts if what you offer is worth at least as much to it as what you ask for, and it can give that every year. It values both at the middle price of its market, halfway between selling and buying. Your diplomacy makes what you offer worth more to it, and what you ask for cost it less. It judges the agreement again before each delivery.
                    </Typography>

                    <div style={{ marginBottom: '8px' }}>
                        <span style={{ fontWeight: 'bold' }}>You offer:</span><br />
                        <select
                            value={tradeOffer.offerResource ? tradeOffer.offerResource.name : ''}
                            onChange={e => {
                                const res = playerResources.find(r => r.name === e.target.value);
                                setOffer({ offerResource: res });
                            }}
                            style={{ marginRight: '8px' }}
                        >
                            <option value="">-- select resource --</option>
                            {playerResources.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
                        </select>
                        <input
                            type="number" min="1" max={MAX_TRADE_AMOUNT}
                            value={tradeOffer.offerAmount}
                            onChange={e => setOffer({ offerAmount: parseInt(e.target.value) || 1 })}
                            style={{ width: '60px' }}
                        /> /yr
                    </div>

                    <div style={{ marginBottom: '12px' }}>
                        <span style={{ fontWeight: 'bold' }}>You request:</span><br />
                        <select
                            value={tradeOffer.requestResource ? tradeOffer.requestResource.name : ''}
                            onChange={e => {
                                const res = npcResources.find(r => r.name === e.target.value);
                                setOffer({ requestResource: res });
                            }}
                            style={{ marginRight: '8px' }}
                        >
                            <option value="">-- select resource --</option>
                            {npcResources.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
                        </select>
                        <input
                            type="number" min="1" max={MAX_TRADE_AMOUNT}
                            value={tradeOffer.requestAmount}
                            onChange={e => setOffer({ requestAmount: parseInt(e.target.value) || 1 })}
                            style={{ width: '60px' }}
                        /> /yr
                    </div>

                    {isComplete && (
                        <div style={{ marginBottom: '8px' }}>
                            Worth to them: <VariableComponent variable={worth} description="What you offer, at what it is worth to them" /><br />
                            Cost to them: <VariableComponent variable={cost} description="What you ask for, at what it is worth to them" /><br />
                            Worth to you: <VariableComponent variable={own.worth} description="What you ask for, at the middle prices of your market" /><br />
                            Cost to you: <VariableComponent variable={own.cost} description="What you offer, at the middle prices of your market" />
                        </div>
                    )}
                    {isComplete && this.state.warning && (
                        <Typography sx={{ mb: 1, color: 'darkorange' }}>⚠ {this.state.warning}</Typography>
                    )}
                    {isComplete && (
                        <Typography sx={{ mb: 1, color: canPropose ? 'green' : 'red', fontWeight: 'bold' }}>
                            {canPropose ? '✓ The NPC will accept this deal.' : `✗ ${reason}`}
                        </Typography>
                    )}

                    <button
                        disabled={!canPropose}
                        style={{ marginRight: '8px', padding: '4px 12px', cursor: canPropose ? 'pointer' : 'not-allowed', opacity: canPropose ? 1 : 0.5 }}
                        onClick={proposeTrade}
                    >Confirm</button>
                    <button style={{ padding: '4px 12px' }} onClick={() => this.setState({ tradeModalOpen: false })}>Cancel</button>
                </Box>
            </Modal>
        </Grid>;
    }
}
