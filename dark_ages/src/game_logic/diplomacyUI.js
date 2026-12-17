import React from 'react';
import Grid from '@mui/material/Grid';
import { Modal, Box, Typography } from '@mui/material';
import { TradeAgreement, npcWillAcceptTrade } from './diplomacy';

/**
 * §5 Diplomacy section — shown in NPC settlement Production tab.
 * Allows player to propose resource trade deals with the NPC settlement.
 * Max 2 active agreements simultaneously.
 */
export class DiplomacyComponent extends React.Component {
    state = {};
    render() {
        const { game, npcSettlement } = this.props;
        const playerSettlement = game.settlements.find(s => s.leader.isPlayer);
        if (!playerSettlement) return null;

        const activeAgreements = (game.tradeAgreements || []).filter(a => a.active);
        const atCap = activeAgreements.length >= 2;

        // Build list of tradeable resources (player produces them)
        const playerResources = playerSettlement.resourceBuildings
            .filter(b => b.unlocked && b.size.currentValue > 0)
            .map(b => b.outputResource);
        const npcResources = npcSettlement.resourceBuildings
            .filter(b => b.unlocked && b.size.currentValue > 0)
            .map(b => b.outputResource);

        const tradeModalOpen = this.state.tradeModalOpen || false;
        const tradeOffer = this.state.tradeOffer || { offerResource: null, offerAmount: 5, requestResource: null, requestAmount: 5 };

        const willAccept = tradeOffer.offerResource && tradeOffer.requestResource
            ? npcWillAcceptTrade(npcSettlement, tradeOffer.offerResource, tradeOffer.requestResource)
            : null;

        const proposeTrade = () => {
            if (!tradeOffer.offerResource || !tradeOffer.requestResource) return;
            if (!willAccept) return;
            const agreement = new TradeAgreement({
                fromSettlement: playerSettlement,
                toSettlement: npcSettlement,
                fromResource: tradeOffer.offerResource,
                fromAmount: tradeOffer.offerAmount,
                toResource: tradeOffer.requestResource,
                toAmount: tradeOffer.requestAmount,
                gameClock: game.gameClock,
                onCancel: (a, reason) => {
                    game.addGameMessage(`Trade agreement cancelled: ${reason}.`);
                    game.tradeAgreements = game.tradeAgreements.filter(x => x !== a);
                }
            });
            game.tradeAgreements.push(agreement);
            this.setState({ tradeModalOpen: false });
        };

        return <Grid item xs={12} style={{ borderTop: '1px solid #ccc', paddingTop: '8px', marginTop: '8px' }}>
            <span style={{ fontWeight: 'bold', color: '#555' }}>Diplomacy</span><br />
            {activeAgreements.length === 0
                ? <span style={{ color: '#888', fontSize: '0.8rem' }}>No active trade agreements.</span>
                : activeAgreements.map((a, i) => (
                    <div key={i} style={{ fontSize: '0.8rem', marginBottom: '2px' }}>
                        📦 {a.fromAmount} {a.fromResource.name}/yr → {a.toAmount} {a.toResource.name}/yr
                        <button style={{ marginLeft: '6px', fontSize: '0.7rem' }} onClick={() => { a.cancel('you ended it'); this.forceUpdate(); }}>Cancel</button>
                    </div>
                ))
            }
            <br />
            <button
                disabled={atCap}
                style={{ fontSize: '0.75rem', padding: '2px 8px', cursor: atCap ? 'not-allowed' : 'pointer', opacity: atCap ? 0.5 : 1 }}
                onClick={() => this.setState({ tradeModalOpen: true })}
            >
                {atCap ? 'Trade cap reached (2/2)' : 'Propose Trade'}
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
                        The NPC will accept if they produce your offered resource at least 1.2× more efficiently than what you request.
                    </Typography>

                    <div style={{ marginBottom: '8px' }}>
                        <span style={{ fontWeight: 'bold' }}>You offer:</span><br />
                        <select
                            value={tradeOffer.offerResource ? tradeOffer.offerResource.name : ''}
                            onChange={e => {
                                const res = playerResources.find(r => r.name === e.target.value);
                                this.setState({ tradeOffer: { ...tradeOffer, offerResource: res } });
                            }}
                            style={{ marginRight: '8px' }}
                        >
                            <option value="">-- select resource --</option>
                            {playerResources.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
                        </select>
                        <input
                            type="number" min="1" max="100"
                            value={tradeOffer.offerAmount}
                            onChange={e => this.setState({ tradeOffer: { ...tradeOffer, offerAmount: parseInt(e.target.value) || 1 } })}
                            style={{ width: '60px' }}
                        /> /yr
                    </div>

                    <div style={{ marginBottom: '12px' }}>
                        <span style={{ fontWeight: 'bold' }}>You request:</span><br />
                        <select
                            value={tradeOffer.requestResource ? tradeOffer.requestResource.name : ''}
                            onChange={e => {
                                const res = npcResources.find(r => r.name === e.target.value);
                                this.setState({ tradeOffer: { ...tradeOffer, requestResource: res } });
                            }}
                            style={{ marginRight: '8px' }}
                        >
                            <option value="">-- select resource --</option>
                            {npcResources.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
                        </select>
                        <input
                            type="number" min="1" max="100"
                            value={tradeOffer.requestAmount}
                            onChange={e => this.setState({ tradeOffer: { ...tradeOffer, requestAmount: parseInt(e.target.value) || 1 } })}
                            style={{ width: '60px' }}
                        /> /yr
                    </div>

                    {willAccept !== null && (
                        <Typography sx={{ mb: 1, color: willAccept ? 'green' : 'red', fontWeight: 'bold' }}>
                            {willAccept ? '✓ The NPC will accept this deal.' : '✗ The NPC will not accept this deal.'}
                        </Typography>
                    )}

                    <button
                        disabled={!willAccept}
                        style={{ marginRight: '8px', padding: '4px 12px', cursor: willAccept ? 'pointer' : 'not-allowed', opacity: willAccept ? 1 : 0.5 }}
                        onClick={proposeTrade}
                    >Confirm</button>
                    <button style={{ padding: '4px 12px' }} onClick={() => this.setState({ tradeModalOpen: false })}>Cancel</button>
                </Box>
            </Modal>
        </Grid>;
    }
}
