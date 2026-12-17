import { BanditRaid } from "./banditRaid";
import { Blizzard, CourtIntrigue, CropBlight, DryHuntingLands, Fire, HuntingGameSurplus, LocalMiracle, MerchantBoom, MineShaftCollapse, NomadsArrive, Pestilence, RatsInStorage, WarmSpell, WolfAttack } from "./settlementEvents";

export * from "./settlementEvents";
export { BanditRaid };
export { EventComponent } from "./EventComponent";

/** All the events that can happen to a settlement of the player. A new event only has to be added here. */
export function createSettlementEvents(settlement, battleCasualtyDeathRate) {
    const eventClasses = [CropBlight, LocalMiracle, MineShaftCollapse, Fire, Pestilence, WolfAttack, CourtIntrigue, WarmSpell, MerchantBoom,
        HuntingGameSurplus, DryHuntingLands, Blizzard, RatsInStorage, NomadsArrive, BanditRaid];
    // Only the bandit raid uses the death rate
    return eventClasses.map(EventClass => new EventClass({ settlements: [settlement], timer: settlement.gameClock, battleCasualtyDeathRate }));
}
