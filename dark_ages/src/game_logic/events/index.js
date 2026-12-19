import { BanditRaid } from "./banditRaid";
import { Blizzard, CourtIntrigue, CropBlight, DryHuntingLands, Fire, HuntingGameSurplus, LocalMiracle, MerchantBoom, MineShaftCollapse, NomadsArrive, Pestilence, RatsInStorage, WarmSpell, WolfAttack } from "./settlementEvents";

export * from "./settlementEvents";
export { BanditRaid };

/** All the events that can happen to a settlement of the player. A new event only has to be added here. */
export function createSettlementEvents(settlement, battleCasualtyDeathRate) {
    const eventClasses = [CropBlight, LocalMiracle, MineShaftCollapse, Fire, Pestilence, WolfAttack, CourtIntrigue, WarmSpell, MerchantBoom,
        HuntingGameSurplus, DryHuntingLands, Blizzard, RatsInStorage, NomadsArrive, BanditRaid];
    // Only the bandit raid uses the death rate
    const events = eventClasses.map(EventClass => new EventClass({ settlements: [settlement], timer: settlement.gameClock, battleCasualtyDeathRate }));
    // Opposite events: while one lasts, the other can't start (question 85)
    const find = EventClass => events.find(event => event instanceof EventClass);
    [[HuntingGameSurplus, DryHuntingLands]].forEach(([First, Second]) => {
        find(First).opposite = find(Second);
        find(Second).opposite = find(First);
    });
    return events;
}
