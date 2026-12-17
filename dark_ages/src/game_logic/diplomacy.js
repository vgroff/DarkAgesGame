/**
 * §5 Diplomacy — Resource Trade Deal
 * TradeAgreement and NPC acceptance logic.
 * Kept in a separate file to avoid circular imports between game.js and settlement.js.
 */
import { daysInYear } from './seasons';

/** Housing and the like can't be stored, so there is never a stock to deliver from. */
export const canBeTraded = resource => resource.cumulates;

/**
 * A yearly resource exchange between two settlements: `fromSettlement` gives `fromAmount` of `fromResource`, and gets
 * `toAmount` of `toResource` from `toSettlement`. If either side doesn't have its goods, nothing is exchanged and the
 * agreement is cancelled. Goods that don't fit in the receiver's storage are overflow: sold up to
 * the trade limit.
 * Max 2 active agreements simultaneously (enforced in UI).
 */
export class TradeAgreement {
    constructor({ fromSettlement, toSettlement, fromResource, fromAmount, toResource, toAmount, gameClock, onCancel }) {
        [fromResource, toResource].forEach(resource => {
            if (!canBeTraded(resource)) throw Error(`${resource.name} can't be traded`);
        });
        this.fromSettlement = fromSettlement;
        this.toSettlement   = toSettlement;
        this.fromResource   = fromResource;
        this.fromAmount     = fromAmount; // units per year
        this.toResource     = toResource;
        this.toAmount       = toAmount;   // units per year
        this.active         = true;
        this.onCancel       = onCancel || null;
        gameClock.subscribe(() => {
            if (!this.active) return false; // Unsubscribes
            if (gameClock.currentValue % daysInYear === 0) this.exchange();
        });
    }
    exchange() {
        const getStorage = (settlement, resource) => settlement.resourceStorages.find(rs => rs.resource === resource);
        const hasGoods = (settlement, resource, amount) => getStorage(settlement, resource).amount.baseValue >= amount;
        const { fromSettlement, toSettlement, fromResource, fromAmount, toResource, toAmount } = this;

        if (!hasGoods(fromSettlement, fromResource, fromAmount)) {
            this.cancel(`${fromSettlement.name} could not deliver ${fromAmount} ${fromResource.name}`);
        } else if (!hasGoods(toSettlement, toResource, toAmount)) {
            this.cancel(`${toSettlement.name} could not deliver ${toAmount} ${toResource.name}`);
        } else {
            getStorage(fromSettlement, fromResource).oneOffDemand(fromAmount, 'trade agreement');
            getStorage(toSettlement, fromResource).deliver(fromAmount, 'trade agreement');
            getStorage(toSettlement, toResource).oneOffDemand(toAmount, 'trade agreement');
            getStorage(fromSettlement, toResource).deliver(toAmount, 'trade agreement');
        }
    }
    cancel(reason) {
        this.active = false;
        if (this.onCancel) this.onCancel(this, reason);
    }
}

/**
 * Check if NPC will accept a trade deal.
 * NPC accepts if they produce the offered resource at least 1.2× more efficiently than the requested one.
 * "Productivity" = building totalProduction / population.
 */
export function npcWillAcceptTrade(npcSettlement, offeredResource, requestedResource) {
    if (!canBeTraded(offeredResource) || !canBeTraded(requestedResource)) return false;
    const offeredBuilding   = npcSettlement.resourceBuildings.find(b => b.outputResource === offeredResource);
    const requestedBuilding = npcSettlement.resourceBuildings.find(b => b.outputResource === requestedResource);
    if (!offeredBuilding || !requestedBuilding) return false;
    const pop = Math.max(1, npcSettlement.populationSizeExternal.currentValue);
    const offeredProd   = offeredBuilding.totalProduction.currentValue   / pop;
    const requestedProd = requestedBuilding.totalProduction.currentValue / pop;
    return offeredProd >= requestedProd * 1.2;
}
