# Review: market, trade, research, privileges (seed 606, Farmlands, The Merchant Prince)

Main game: `game.json`, played to day 154 (Year 13, Day 10). Side games for single tests: `m.json`, `m2.json` to `m10.json`, all seed 606 on Farmlands except `m5.json` (seed 7).

## 1. Story
I played a Celtic "Merchant Prince" who wanted to live off trade. Instead he spent 150 days keeping 34 to 38 people barely fed and warm. The money came from selling the 100 starting stone bricks (3.78 each). After that the treasury bounced around zero, and I went bankrupt about eight times. The village never grew: 37 people on day 1, 34 on day 154 after a fire and a wolf attack. Research came mostly from trading food and wood with the neighbour. The two things that actually helped were stone tools (+15% productivity) and a brewery. It was hard in a fiddly way rather than an interesting one, and the market and trade systems turned out to have little depth.

## 2. Potential bugs, issues and exploits

**a. Exploit: debt costs nothing, so on any day you aren't bankrupt you can buy as much as you like.** (seed 606, `m2.json`, day 1.) With a treasury of 10 I ran `buy food 5`, `buy coal 5`, `buy wood 5`, `buy stone 5` and `buy stone weaponry 5`. Each was capped at 18.43 a day and was bought in full, for 117.63 gold, leaving the treasury at -107.63. After that, market purchases are simply switched off. There is no interest, no loss of happiness or legitimacy, and no event. When the rebels take "half your gold" they take 0 and leave the debt (`m6.json`, day 12). Gold is only used for buying, so the only cost of debt is that you can't buy until you are back above 0. In the main game I used this on Year 5, Days 8 to 11 to get 100 food and 100 wood in time for my trade deliveries. Expected: you can't buy beyond your treasury, or debt has a real cost.

**b. Purchase orders stay hidden while you are bankrupt and come back on their own.** (seed 606, `game.json`.) On Year 3, Day 1 I ran `buy wood 1`, which set the maximum of 0.63 a person a day, and I went bankrupt. The market line then showed "Purchases of wood per inhabitant per day: 0/0.63", but the setting was still stored at 0.63 (you can only see that in the `market/wood/buy prop` tooltip). On Year 5, Day 1 I ran `sell wood 0.05`, believing I was buying nothing. The game took it as lowering the hidden 0.63 order to 0.58. The next day the treasury was positive again, the old order came back, and it bought 20.95 wood for 26 gold, which made me bankrupt again. The same thing happened on Year 6, Day 4 with food and wood orders from Year 5. Expected: bankruptcy cancels purchase orders, or the market line keeps showing the stored order (for example "0.63, paused while bankrupt"), and there is a message when buying resumes.

**c. The Merchant Prince's "Excels at market income and trade deals" is not true.** (seed 606, `m4.json`, day 1.) With Merchant Prince (Diplomacy 0.7) the food price was 0.72/1.28 and the neighbour valued "50 food for 95 wood" at 64.5 against 122.56. After `preset centurion` (Diplomacy 0) every price and both trade values were exactly the same. In the whole game, Diplomacy shows up only as "Leader Diplomacy effect +0.07" in popular support. Expected: diplomacy improves prices or how the neighbour values a deal, or the preset text changes.

**d. A trade agreement is never better than the market, so trade agreements are pointless except for research.** The neighbour values what it gets at its sell price and what it gives at its buy price:
- wood it gives: 1.29 each
- food it gets: about 1.16 to 1.29
- stone bricks it gets: 3.55
- coal it gets: 0.449
- research it gives: 0.709

So every deal it accepts is worse for me than going through the market. For example, 30 stone bricks get 83 wood from the neighbour, but on the market they sell for 113 gold, which buys 91 wood. The only things worth trading are goods the market doesn't have. Research is the main one, and 100 food a year for 100 research was my best source of research. Also, the neighbour accepted anything that favours it: "100 coal for 1 research", "100 stone bricks for 80 wood" and "10 beer for 1 wood" were all accepted at once, with no "are you sure". Expected: some reason to trade with the neighbour (better rates with good relations, diplomacy, or goods you can't buy otherwise), and a warning before accepting a deal that is clearly bad for you.

**e. Trade deliveries happen silently.** They happen on Spring Day 1 and are all or nothing; I checked this several times. For example, food went from 139.23, +1.906 that day, -100 = 41.13, and research from 23.54, +2.02, +1 +100 = 126.56. A delivery that works gives no message. It doesn't appear in the daily change, in `resources/food/change` or in "start of day", and nothing shows when the next delivery is due. A delivery that fails gives "Trade agreement cancelled: Village 1 could not deliver 100 coal" (Year 2 Day 1, Year 7 Day 1). That is the same as the known "cancelled without warning", but there is no countdown either.

**f. When you are buying, "sell X" stops at zero instead of switching to selling (and the other way round).** (`m3.json`.) Starting from buying 0.15 coal, `sell coal 0.3` left me buying and selling nothing. I expected to end up selling 0.15. The help only says "Selling more first buys less". The history also records it misleadingly: `sell stone 0` was logged as "buy stone 0.1" and `buy wood 0` as "sell wood 0.1" (`history`, Year 2 Day 1).

**g. Demolishing your only storage turns your whole starting stock into gold.** (`m.json`, day 1.) It sold 18.43 of each good as overflow for +134 gold. That includes 66 gold from stone bricks, iron and iron weaponry, which can't be sold on the market at that point. The rest of the stock is lost, so it is a trade-off rather than a clean exploit. Still, overflow sells goods that the market doesn't list.

**h. "Village 1 is experiencing food shortages!"** (Year 5, Day 12) appeared when I lowered the food ration to 0.45 while I had 105 food. Nothing was short; I chose that ration.

**i. Upgrade costs show "Need 0 labour time, Need 0 stone bricks, Need 0 iron"** for buildings of size 0 (Toolmaker and Stone Weapon Maker, Day 1). Once the building has size 1 they show the real costs (100 labour, 50 bricks, 50 iron), so the costs seem to grow with building size and the size-0 text is misleading. Also, the research text "Iron Tools: Unlock building upgrade Blacksmith (Iron)" names a building that doesn't exist: the upgrade belongs to the Toolmaker.

## 3. Difficult, unclear or annoying things
- **Bankruptcy repeats every other day.** When you are slightly negative, purchases stop for a day, the treasury goes positive, and buying starts again. Each round adds another "You are bankrupt!" message, plus the status text "Bankrupt in ~0 days". On Year 1, Days 7 to 12 this happened three times.
- **Market prices change without explanation.** The food "Ideal price" changes with the harvest: 1 normally, 1.11 for a poor harvest, 1.33 for a very poor one. The tooltip doesn't say why, and "ideal price" can't be inspected.
- **The market only lists goods you can make.** Stone bricks appeared on the market only after I researched Stonecutting. On day 1, iron, stone bricks and iron weaponry are in stock but can't be sold. That is how I discovered I had 378 gold worth of bricks.
- **Trade limits move.** "Village 2 can't give X" changes over time (wood 95.8 → 90 → 83.3, research 100 → 72) and doesn't say why. Food and coal were "only 0" for the whole game.
- **Inspect paths don't work for nested tooltips.** `inspect "food market sell price/market sell price factor"` says "Nothing is called...", even though the tooltip shows exactly that line.
- **Hidden size limits.** The hunting cabin can't grow beyond size 3; you only find out when building fails.
- **Small numbers, no growth.** The population growth rate is 1.00052 a day (about +2 people in 100 days), so 150 days are spent shuffling the same 34 to 37 workers.

## 4. Things you learnt that should have been clear from the start
- Trade deliveries happen on Spring Day 1, all at once, and you need the full amount at that moment.
- `buy`/`sell` amounts add to the current setting (+0.1 twice gives 0.2). They are capped at 0.25 + trade factor^0.75 per person a day (0.5 to 0.63 in my games), and they stop at zero.
- Debt has no cost (see 2a).
- Changing a privilege gives -0.05 legitimacy ("Changed privileges recently") each time. The effects apply immediately, while the clock stays stopped until you confirm.
- Seasons change the ideal coal (0.5 in summer, 1 in spring and autumn, 1.5 in winter). Winter hunting halves only through the "dry hunting lands" event.

## 5. Things you learnt by playing that shouldn't be spelt out
- Stone tools are the best investment: 2 toolmaker workers give +15% general productivity (1.00 → 1.15 at once).
- A brewery turns 1 food into about 5 beer, and beer gives as much happiness as food.
- Beer is worth 1.7 gold per food used, against 0.76 for selling the food.
- The stone weapon maker turns 0.30 inputs into 0.85 weaponry (0.97 gold each). It is the only market arbitrage I found that pays.
- Selling your starting stone bricks early gets you out of debt.

## 6. Suggestions and recommendations
- Give debt a cost, or stop purchases at 0 treasury. Clear purchase orders on bankruptcy, or show them as paused.
- Make diplomacy affect the neighbour's valuations and/or market prices, as the Merchant Prince text promises.
- Give the neighbour a reason to offer better than market rates, for example goods the market doesn't sell. Show the next delivery date and send a message on each delivery. Warn before a delivery will fail (see the known issue).
- Make `sell N` while buying (and the other way round) cross over to the other side, or say clearly that it stops at zero. Fix the inverted `history` lines.
- Explain the harvest effect in "Ideal price". Let nested tooltip lines be inspected by path.
- Show maximum building sizes before you try to build.

## Verified as correct (numbers match the texts)
- **Research effects:**
  - Larger Plough ×1.03, Selective Breeding ×1.03 (farm)
  - Larger Axes ×1.1 (lumberjack's hut)
  - Larger Kilns ×1.1 (charcoal kiln)
  - Using the shavings: efficiency ×1.1, so wood per worker falls from 1 to 0.909
  - Basic Administration ×1.02, Productivity Incentives ×1.03 (general productivity)
  - Ageing ×1.3 (brewery: 1.16 → 1.50)
  - Gravel Paths and Brick Roads: trade factor coefficient 0.2 → 0.35 → 0.5, which gives 0.16 → 0.27 → 0.39
  - Every unlock (tavern, church, apothecary, brewery, quarry, toolmaker, stonecutter, bowyer, stone weapon maker, wooden huts, brick houses) worked.
- **Privileges:**
  - Noble 4/3/2/1: legitimacy +0.6/0.45/0.3/0.15 and productivity -10/7.5/5/2.5%. All matched.
  - Sunday afternoons off: happiness ×1.075, productivity ×0.98.
  - Longer services: happiness ×1.05, church ×1.35 (0.81 → 1.09), productivity ×0.98.
- **Market:**
  - Prices: sell = ideal × (0.65 + 0.28·tf^0.75), buy = ideal × (1.35 − 0.28·tf^0.75). Checked at trade factors 0.16, 0.27 and 0.57 (merchant boom).
  - Selling never takes food from the citizens.
  - Overflow: sold up to the trade limit, the rest lost (4.87 × 0.97 = 4.73).
  - You can't buy into a full storage.

## 7. Automatic checks
Nothing new. All warnings in `game.json` were marked "(known: population changes first)". The side games found nothing new.

## 8. Numbers (main game, `status`)
Day 10, Winter, Year 13 (day 154): population 34, happiness 0.46, health 0.88, treasury 30.58, popular support 0.25. I did not lose the settlement.
