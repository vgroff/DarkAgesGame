# When an NPC accepts a trade agreement

Agreed with Vincent on 2026-12-17. Built on 2026-12-17: `judgeTrade()` in `diplomacy.js`, used by `proposeTrade` in `playerActions.js`.

## Before
`npcWillAcceptTrade()` accepted if the NPC made at least 1.2 times as much per person of what it was offered as of what it was asked for. It ignored prices, amounts and whether the NPC needed the goods. It has been removed.

## New rule
The NPC accepts if what it gets is worth at least as much to it as what it gives.

- **Value of a good to the NPC, per unit**: its own market *buy* price if it is running out of it (the stock shrinks), as it would have to buy it otherwise. Its market *sell* price if not, as that is all it would get for it.
- **Worth to them** = amount offered × its value. **Cost to them** = amount asked for × its value.
- It also has to be able to deliver: what it has in stock, plus what it gains in a year, is at least the yearly amount.

Both sides can gain, as a deal avoids the difference between the market's buy and sell prices. Example with a base price of 1, so selling for 0.72 and buying for 1.28: an NPC with plenty of food but short of wood gives up to 17 food for 10 wood (12.8 / 0.72).

## Keep it simple and explainable
- Everything is a Variable that the player can hover over, down to the market prices: the value of each good (with the reason, running out or not), worth to them, cost to them. Show the last two in the trade window, so that the player can see why an offer is refused and change it.
- No hidden bonuses or margins.
- The rule goes through `proposeTrade` in `playerActions.js`, so the UI and other ways to play give the same answer and reason.
- Whether the stock shrinks is judged without the proposed deal. It is only checked when the deal is proposed: after that it runs until someone can't deliver or the player ends it.

## Tests
Amounts matter; an NPC that is short of a good pays more for it than one that has plenty; absurd offers (1 for 100) are refused; it refuses what it can't deliver; the numbers shown are the ones used.

## How it was built
- "Running out" means that the stock's daily change (what is added today minus what is used today) is below 0.
- "What it gains in a year" is 12 × that daily change, added to the stock at the end of today.
- Research has no market. Its prices are worked out in the same way as the market's: the ideal price of the library's research, times the market's buy or sell factor. (Decided by the agent that built it: ask Vincent if it should be different.)
- A good can't be traded for itself.
