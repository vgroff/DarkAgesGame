/**
 * The order of things at a tick, as priorities of subscriptions to the game clock (higher goes first).
 * What was shown during the day is banked before anything else happens (priority 0), like events that change prices.
 * - The population goes first: those who arrive overnight still eat, and that must leave the stock.
 * - The treasury goes after the storages: a purchase can bankrupt you, which stops buying, but you get what you paid.
 */
export const bankingOrder = { population: 4, stopSharing: 3, storages: 2, treasury: 1, startSharing: -1 };

/** Shares out the goods of one settlement. All its storages have the same allocator. */
export class ResourceAllocator {
    /**
     * At a tick, every storage must bank what was shown during the day, and the treasury what was sold. If a storage
     * shared out its new stock before the others are done, they would bank something else. So we stop sharing until all
     * is banked, and until everything else of that tick has happened as well.
     */
    constructor(gameClock) {
        this.storages = [];
        this.isBanking = false;
        gameClock.subscribe(() => { this.isBanking = true; }, bankingOrder.stopSharing, 'stop sharing');
        gameClock.subscribe(() => {
            this.isBanking = false;
            this.storages.forEach(storage => storage.updateDemands(0));
        }, bankingOrder.startSharing, 'start sharing again');
    }
    addStorage(storage) {
        this.storages.push(storage);
    }
}
