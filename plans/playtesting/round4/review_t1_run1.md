# Review run 1 (seed 1212, farmlands, The Chieftain, default difficulty, 241 days)

## 1. Story
A chieftain with 37 people who never got off subsistence. I sold the starting stone, iron and bricks to buy food and coal, ran the treasury to 0 by year 3, and spent the rest of the game on rations of about 0.6 and permanent food shortage. A bandit raid at day 66 (no gold, no soldiers) cost people and a hut level. The only real progress came late: weapon makers and a bowyer turned into an army of 87. Hard, not much fun; I did badly (pop 35, research stalled).

## 2. Potential bugs, issues, exploits
- Seed 1212, day 1: `privilege noble -1` then `+1` and confirm: popular support went 0.22 -> 0.03 -> 0.13, not back to 0.22. Expected the undo to restore it. Noble -1 gave only +0.02 productivity for -0.19 support, so it is a trap, but the lingering penalty is odd.
- Soldiers are capped at population, but stone weaponry keeps being produced and then sold as overflow (about 1 gold each); this is an income source. Disarming into a full store loses the weapon (checks: "storage is full, the rest is lost") although the text promises it goes back.
- Bandit raid, day 66: after `choose bandit 2` and `battle move in` + 3x `battle clash` the screen gave me no clear win or lose line, only messages "fewer people than workers"; population 37 -> 32 and Wooden Huts 4 -> 3. I could not tell whether I won. Expected a clear result and a casualty list.
- Assigned workers vanish silently: after the raid, Farm went from 13 to 8 without my action and later "Farm 5/20" after I assigned 3 elsewhere; had to find it by looking at status.

## 3. Difficult, unclear or annoying
- Full rations at the start drain food in 2 days (food 21 vs -15/day); the tutorial hint (0.6) is needed but 0.6 gives support 0.03.
- Prices: buying 0.01 per inhabitant per day is hard to translate to gold/day; a treasury forecast per setting would help ("Gold runs out in ~N days" helps, only at the top).
- `buy coal 0.1` adds to the current amount; coal buy cap is 0.497 per person (message says "can't buy more than 0.497").
- Advance stops every season and for each message, so 240 days is ~90 commands; commands got slow (about 30 s each in year 15+).
- Labour time stock (500) is consumed by upgrades and quarry; with no construction workers nothing can be built for a long time, and this is not shown anywhere as a warning.
- Wood is a hidden bottleneck: the kiln eats it, and every building needs it.

## 4. Should have been clear from the start
- Selling stock for gold is the only early income, and the starting stone is needed later (gravel paths 25 stone, weapon maker 20 stone).
- Soldiers are capped at population; weaponry only helps up to that.
- Explicit income: there is no tax, only market sales.
- Population cap = housing; homeless shows up only after a raid.

## 5. Learnt by playing, should not be spelt out
- Hunting beats farming per worker; hunting cabin max size 3.
- Long bows (atk 4 for 5 bows) beat short bows per soldier; bow production cap is the limit.
- Summer coal surplus is stocked for winter (demand x1.5).

## 6. Suggestions
- Show in `status` a projected gold per day and which good limits growth.
- Tell the player when the raid is coming, or give a cheap starting garrison; with 0 gold and 0 soldiers a raid is unanswerable.
- Show battle result and casualties clearly.
- Make early research cheaper or the library better (2 workers give 1.75 research/day; the techs I wanted cost 150-400).

## 7. Mistakes and second run
Mistakes: sold stone/iron/bricks for consumption instead of selling steadily and building a quarry at once; upgraded Mud Huts (200 labour, 100 wood) too early; ended up with 0 labour and 0 gold; moved farmers into the library/quarry without checking food; no soldiers before the day-66 raid. Second run: ration 0.7, keep stone, build quarry + stone weapon maker + bowyer by day 20 (army is free), 3 hunting cabins early, a construction crew of 2-3 always, keep 30 gold for tribute, take every nomad event.

## 8. Automatic checks (new)
- [error] day 20: shares of goods: wood for charcoal kiln is 5.66 left over, expected nothing, as they did not get everything (they want 5.21, there is 5.66).
- [error] day 88: outdated value: population size external is 32, expected 31 (does not match its own base value and modifiers).
- [text] day 183-192: promised cost of `disarm stone spears N` for stone weaponry is 0 (expected N): the storage is full, so the rest is lost.
- Others were "population changes first" warnings (known).

## 9. Numbers
Day 241 (Year 21, Spring day 1). Population 35, happiness 0.30, health 0.67, treasury 0, popular support 0.09, army strength 87.1 (35 soldiers), research stock 186.6 (about 2 per day, only ~290 earned in total), settlement not lost; "food shortage" warning active.
