# Review, run 1: seed 808, Marshlands, intended difficulty, preset The Scholar

## 1. Story
My Scholar ran a marsh village of 37. Early on I moved coal from the charcoal kiln to the peat bog (it needs no wood), upgraded to wooden huts, filled the library and found that stone tools add about 11% productivity. The village was stable at about 36-39 people until day 63. Then a bandit raid came while I had no soldiers and 22.5 gold, 8.5 short of the 31 tribute. My 5 armed men lost the fight, and the bandits took all the stock, killed 5 people and knocked a hunting cabin down a size. The rest of the run was recovery plus a stone-spear militia. On day 112 I was at about the same level as on day 50. It was moderately hard. Finding things in the tooltips was fun. The raid felt like a coin flip that undid 60 days of play.

## 2. Potential bugs, issues and exploits
- **Arming with weapons made today says "Done." but does nothing.** Seed 808, day 85 (Y8 D1). The stone weapon maker had just made weapons, and the stock showed 5.01 stone weaponry. `arm "stone spears" 5` said "Done.", the history logged it, and `options` listed `arm stone spears 1` as possible, but no soldier was armed. I reproduced it on day 86 with `arm stone spears 1` (stock 1.26, of which 1.25 was made today: `inspect "resources/stone weaponry/amount"` shows turn start 0.01). It seems only the stock at the start of the day can be used. Expected: either it works, or "Not allowed: only 0.01 weaponry at the start of the day". The automatic checks flag it as well.
- **The top bar treasury is not the money you can spend on a tribute.** Day 63 (Y6 D3), bandit raid. The tribute was 31 gold and I had 22.55. I sold stone bricks (`sell stone bricks 0.1`) and the top bar then showed "Treasury: 36.85(+14.3)". The tribute was still refused: "The tribute is 31 gold, and you have 22.55". The bar shows money from today's sales that doesn't count yet. Expected: the bar shows what you can spend, or the refusal says that today's sales only arrive tomorrow. After the raid looted the bricks, the treasury went back to 22.55, so the sale never happened, although the bar had shown it.
- **You can build with labour that you then take away again (goods from nothing).** Day 104 (Y9 D9), as the checks report it. I built a library with labour that included today's construction output, then moved a construction worker to the library on the same day. The labour was spent, but the production that paid for it was removed. A small exploit: pay for a build with today's output, then reassign the workers.
- **Building on credit.** On Y3 D1 the brewery was built while I didn't have the 50 wood. `inspect resources/wood/demand` then showed "Wood owed for building, paid first: 6.49". If that is intended, the build line should say "you will owe X wood". On another day `build brewery` was refused with "You need 20.334 more wood", so it isn't clear when credit is allowed.
- **The bandit count went up when I armed soldiers.** Day 63: "5 bandits threaten Village 1, against your army strength of 0". After `arm iron spears 5` it said "6 bandits ... against your army strength of 4.8". If raids scale with your army, arming during the event makes things worse, and that isn't explained. This is a guess from a single case.
- **inspect doesn't find names that the status screen shows.** `inspect "food stock, daily change"` and `inspect "happiness from food"` give "Nothing is called ...", although both appear on screen or inside a tooltip. You have to know paths like `resources/food/demand`.

## 3. Difficult, unclear or annoying things
- **The first bandit raid (day 63) is out of scale with everything else.** "Do nothing" takes *everything* in storage, weapons included, kills 5-8% of the people and damages buildings. Nothing earlier hints that you need an army or a gold reserve. You start with 0 soldiers, 10 gold and no gold income unless you sell goods. I lost about 100 food, 80 coal, 100 wood, 60 stone, 100 bricks and 26 iron. Food ran out, health fell from 0.94 towards 0.49, and it took about 15 days to stabilise.
- **Battle moves aren't explained.** `help battle` only lists the move names. Manoeuvre had a 10% success chance with strategy 0.1, and its major failure gave a -15% ground advantage. I had no way to know the odds or what "skirmish" does without trying.
- **Population hardly grows by itself.** Growth is 0.00035 × health terms, about 0.05% a day, so about 0.02 people a day for 37 people. Over 112 days the population only changed through events (wolves -2, nomads +3 twice, the raid -5). Health and housing therefore matter very little, and the apothecary is almost pointless: 1 worker gave +0.1 health, which changes growth from 0.00058 to 0.00065.
- Messages like "Warning: Village 1 has 4 unemployed workers" pile up on day 1 while you are still assigning people. That is noise.
- The upgrade of Dirt Paths to Gravel Paths costs 100 labour and 50 stone (for size 2), while the research only said "Unlock the upgrade". That is fine, but labour is very scarce. A construction worker makes about 1 labour a day, and the cheapest useful builds cost 20-50.

## 4. Things you learnt that should have been clear from the start
- That raids exist and what failing one costs. The tutorial could say "keep some gold for a tribute, or some soldiers".
- That `arm` can only use weapons in stock at the start of the day (see the bug).
- That happiness and health move 10-20% of the way to their target each day. The tutorial says they "drift", but not that a 3-day ration cut costs very little.

## 5. Things you learnt by playing that shouldn't be spelt out
- The peat bog (Marshlands) makes 3.17 coal per worker with no wood. The kiln makes the same but needs 0.95 wood per worker, so the bog is about twice as efficient.
- Stone tools: +0.15 × (tools ration)^0.8 general productivity. One toolmaker (about 25 tools a day for 36 people) gave +0.11, which was by far the best investment in the game. One quarry worker keeps one toolmaker supplied with stone.
- Beer: 0.2 × sqrt(ration). One brewer gives +0.07 happiness for about 1.9 food. That is much cheaper than raising the food ration (0.2 × r^1.25).
- Wooden huts gave +0.15 happiness at once, for 200 labour and 100 wood.
- The coal ration is also a happiness *multiplier* (0.5 + ...). At 0.7 it was 0.92, so it matters more than the food ration.
- Noble privilege levels: each gives about 0.14 legitimacy for 2.5% productivity. The citizen privilege gives +7.5% happiness for 2%, which is worse, so I kept all 4 noble levels all game.
- Soldiers keep their jobs. Twenty soldiers made of stone spears (0.6 attack each) cost me nothing.
- Cutting the coal ration only for the 3 blizzard days (from 0.7 to 0.55 or 0.45) got me through a coal demand of +1 for almost no happiness cost.

## 6. Suggestions and recommendations
- Warn about raids before the first one, or make the first raid smaller.
- Make `arm` either work with today's production or refuse it with a reason.
- Show what can be spent, or mark today's trade as pending, in the treasury bar.
- `help battle` should explain the moves and what they depend on.
- Either make population growth noticeable, or say clearly that people only come from events and housing. As it is, health and the apothecary are close to useless.
- Let `inspect` find the labels shown on the status screen.

## 7. Mistakes and a second run
- I sold 74 of the 100 iron by forgetting to stop `sell iron`, and gained about 66 gold that I then spent on winter coal. Later I had no iron for weapons and no gold for the tribute.
- I had no defence and no gold reserve on day 63. That was the decisive mistake. Plan: keep at least 35 gold, or arm the 5 iron weapons at the start and build a stone weapon maker early.
- I built the toolmaker on day 34. It should be one of the first buildings: 25 wood, 20 stone and 1 worker for +11% productivity.
- I wasted 25 wood on an apothecary.
- I spent the 101 starting wood on wooden huts on day 1, so I had no wood for hunting cabins or the toolmaker for a week. Next time: toolmaker first, then hunting cabins, then huts.
- I had no construction workers early, so labour ran out around day 50 and slowed every build.
- Second run plan: Scholar again. On day 1: research stone tools, quarrying and stone weaponry next to wooden huts. Build the toolmaker on day 1 and keep the 100 stone for it. Put 6 workers in the peat bog and 2 in the library. Grow hunting to 9 jobs. Arm 5 iron spears early and keep a gold reserve of about 40 by selling a few stone bricks. Put 1-2 people in construction from the start.

## 8. Automatic checks
New in this game (apart from the known "population changes first" warnings):
- `[warning] day 84, action without effect: "arm stone spears 5" is no change, expected a change, or a reason why it is not allowed.` (with the [text] promised cost lines for stone weaponry and stone spears)
- `[warning] day 85, action without effect: "arm stone spears 1" is no change ...` (same)
- `[error] day 104, goods from nothing: labour time is 2.373, expected at most 2.002. More is used today than there is.`

## 9. Numbers
Day 112 (Y10 D4, summer): population 38, happiness 0.52, health 0.98, treasury 35.37, general productivity 1.25, popular support 0.23, army 26 stone spears and 3 iron spears (strength about 13), research 7.5 a day. Settlement not lost.
For comparison: day 61 (Y6 D1, before the raid): pop 39, happiness 0.46, health 0.93, productivity 1.29, food 100, coal 71, research 5.2 a day. Day 97 (Y9 D1): pop 38, happiness 0.51, health 0.96, productivity 1.29, treasury 35.
