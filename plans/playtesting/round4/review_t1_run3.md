# Review run 3 (seed 1212, farmlands, Chieftain, default difficulty, 244 days)

## 1. Story
Using t3's idea I researched the mining and bow line on day 1, built a coal pit (no wood burnt), a bowyer and a stonecutter, and sold bricks to the neighbour for research. Army and research were far ahead of run 1 by day 60. Then fires, wolves and pestilence cut the population from 37 to 28 around day 105, and I never regained a margin: wood 0, treasury 0, support about 0 again. Better than runs 1 and 2 on research, similar on GDP; not fun in the second half.

## 2. Potential bugs, issues, exploits
- Trade: `trade 18 stone bricks for 100 research` was accepted twice on day 7 (both for 100 research each year), but from year 3 or 4 only one delivery came, and by day ~88 `neighbours` showed "No trade agreements" without any message to me. Deals vanish silently (as t3 reported); expected a message saying the neighbour is out of research.
- Population loss: fire (year 9) destroyed 2 sizes of Mud Huts at once, 10 people homeless, and the population fell 37 -> 28 within ~20 days (fire + pestilence + wolf attack + hunger). Hard to see a way to prevent this with 0 gold and no wood.
- Soldiers cannot exceed population, so army strength = 4 x population; losing population loses army strength. Soldiers cost nothing (known).
- The "arm long bows" loop failed with "You need N more bows" while the bows stock shown was a fraction; I could not read the exact bow stock easily (army screen shows rounded numbers).

## 3. Difficult, unclear or annoying
As before (slow commands after year 10, wood and labour time hidden bottlenecks, treasury "0(0)" with no income). New: events that kill buildings (fire) leave homeless people and there is no quick fix without labour time; keeping a construction crew costs workers I did not have.

## 4. Should have been clear from the start
As before, plus: the coal pit (Surface Mining) gives 4.3 coal per worker and uses no wood; the neighbour pays 100 research for 18 stone bricks per year (1 stonecutter's output) but only for a few years.

## 5. Learnt by playing, should not be spelt out
As before.

## 6. Suggestions
- Tell the player when a trade partner cannot deliver any more.
- Give the player a way to rebuild after fire without 220 labour time (a crew warning, or cheap emergency rebuilding).
- Population is the one real limit: events remove 5-10% at once and growth is 0.05%/day, so one bad year undoes 10 years. Consider a growth rate or immigration that rises when happiness and food are high.

## 7. Mistakes and a second run
Compared with run 1 (R1) and run 2 (R2), at days 60/120/180/240 (approximate, from my own status; the official measures are authoritative):
- Army: R1 0 / 4 / 25 / 87; R2 80 / 152 / 153 / 153; R3 ~83 / ~115 / ~116 / ~120. Army is capped by population (31 soldiers at the end), so the pop crash cost me about 30 strength relative to R2.
- Research earned: R1 58 / 58 / 106 / 210; R2 57 / 159 / 261 / 363; R3 about 300 by day 60 (two bricks deals, productivity techs bought) and about 1000 by day 244 (stock 472 plus 1555 spent minus 1000 start). Much better, from the trade and a library of 2.
- Population: R1 36/35/37/35, R2 36/37/38/39, R3 36/31/30/32 (worse). Support 0.0-0.1 (R3), like R2.
- GDP per day I expect about the same as before (mid 30s): the same ~35 people do the same jobs. I did not raise GDP.
What I took from others: from t3, mining line on day 1, coal pit, bricks-for-research trades, kept wood for a while; from my own run 2, army first with long bows.
Still wrong: 2 workers in the library only (research could have been 3x higher in the 20 years with one more library size); no gold reserve and no wood reserve for rebuilding after the fire; let wood drop to 0 from year 12 (1 lumberjack, then none) so nothing could be built; no construction crew; no tavern/brewery or housing upgrade to raise happiness and population; never used the neighbour more once the deal ended (should have sold the 100 iron or 100 stone early to stay above 0 gold).

## 8. Automatic checks
Nothing new reported to me in this run's output (I did not run `checks` for it); the same "population changes first" style warnings as before.

## 9. Numbers
Day 244 (Year 21, summer day 4). Population 32, happiness 0.34, health 1.0, treasury 0, popular support 0.08, army strength 119.7 (32 soldiers), research stock 472 (about 1000 earned in total). Settlement not lost.
