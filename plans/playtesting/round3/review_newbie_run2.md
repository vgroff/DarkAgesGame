# Review 2 - newbie, seed 909, Farmlands, easy, Chieftain (second run, run2.json, 88 days)

## 1. Story
Same village, same events (they came on exactly the same days: blight day 30, rats/nomads days 40-41, fire day 46, blizzard day 47, warm spell day 59, hunting events and blight days 70-72). This time I sold the stone bricks on day 1 to buy wood, put 2 people in the library at once (4 from day 13), moved farmers to the hunting cabins and kilns, upgraded to gravel paths, and went into every winter with 60-125 coal. The village was much more comfortable: no shortage at all, and the blizzard did no harm. But it ended with **39 people instead of 40**, and happiness 0.42 instead of 0.40. Better managed, not bigger. Still not lost, and still slow after day ~30.

## 2. Potential bugs, issues and exploits
- **The fire message, reproduced.** Run 2, Y4 D10 (day 46): "fire!" again took library size 2 -> 1 and 3 people this time (2 in run 1). The message again said only "1 worker lost their job at the farm", though 2 library jobs also went. Same as run 1.
- The "paused while bankrupt" label from run 1: in run 2 I had 111 gold during the blizzard and bought wood at 0.1 (under the 0.25 cap), so I did not see it again. Not reproduced, not disproved.
- Otherwise as in run 1.

## 3. Difficult, unclear or annoying things
As in run 1, plus:
- **Better play did not change the population at all.** 37 -> 39 (run 2) vs 37 -> 40 (run 1). Growth is ~0.0006/day whatever I do (health 1.04 instead of 0.96 changes it in the 5th digit). The only growth is the nomads event (+3, the same in both runs), and the fire takes more people when the village is bigger. As a new player I can't see any lever that grows the village in 88 days. If research is the growth (as some say), the game doesn't tell you that.
- **Happiness is stuck at ~0.41 whatever you do** at rations of 0.6-0.7. Food ration 0.6 -> 0.7 raised the target only from 0.408 to 0.428. Popular support stayed at 0.20-0.24 in both runs. That is fine (it only needs to be positive), but it makes happiness feel irrelevant.
- **Stone Tools was a trap.** I researched it (100) and found that the toolmaker needs 0.92 stone and 0.92 wood per worker, with no quarry and only ~100 starting stone, which I had partly sold. The research line says only "Unlock toolmaker". The input appears only when you look at `buildings`.
- **Gold piles up with nothing to spend it on.** From day 6 I had 76-130 gold. It can only buy goods on the market (and only up to 0.5 per inhabitant, 0.25 in a blizzard). No building or research costs gold. (Known: "the use of gold is being discussed".)
- The research costs (150-400) vs library output (~1.1 per worker per day) still feel steep. 4 library workers gave ~370 research in 88 days.

## 4. Things you learnt that should have been clear from the start
As in run 1, plus:
- **Gravel paths are a huge, cheap boost:** Gravel Paths research (150) + a second Dirt Paths (20 labour, no wood) + the upgrade (50 labour, 25 stone) raised general productivity from 0.92 to 1.01 (+10%), and also raised the trade factor (the food buy price fell 1.28 -> 1.06). The tutorial mentions roads only as "Build Roads to unlock trading". Nothing hints that roads are one of the best productivity investments.
- The construction site workers are idle at the start (800 labour in stock), so moving them is free.

## 5. Things you learnt by playing that shouldn't be spelt out
As in run 1, plus:
- Seasonal shifting works well: in spring/summer 3 kiln workers go to the lumberjacks (or farm), in autumn they go back. In summer the kilns at full staff make +16 coal/day, which builds the winter stock.
- Selling the starting stone bricks (3.6 each) on day 1 pays for all early wood: the treasury still grew +7.7/day while buying 14.8 wood/day.
- "Destroy some fields" costs nothing when the farm has more jobs than workers (known: cheap).
- The events of a seed come on the same days whatever you do, so a second run can prepare for them (coal for the day-47 blizzard).

## 6. Suggestions and recommendations
As in run 1, plus:
- Show what a building needs before you research it ("Unlock toolmaker (uses stone and wood)").
- Mention in the tutorial that roads raise productivity.
- Give the player some lever for population, or say plainly that growth is slow and comes from events/research.
- Give gold a use (known to be under discussion).

## 7. Mistakes and a second run (comparison)
What I did differently, and whether it worked:

| Day | Run | Pop | Happiness | Health | Gold | Food | Coal | Productivity |
|---|---|---|---|---|---|---|---|---|
| 13 (Y2 D1) | 1 | 37 | 0.41 | 0.96 | 26.7 | 50.7 | 19.6 | 0.90 |
| 13 | 2 | 37 | 0.41 | 0.96 | 129.7 | 70.2 | 58.1 | 0.92 |
| 25 (Y3 D1) | 1 | 38 | 0.41 | 0.99 | 44.4 | 68.7 | 17.7 | 0.90 |
| 25 | 2 | 38 | 0.41 | 0.96 | 98.8 | 88.5 | 80.5 | 1.01 (gravel) |
| 37 (Y4 D1) | 1 | 38 | 0.45 | 1.00 | 42.9 | 63.8 | 30.0 | 0.90 |
| 37 | 2 | 38 | 0.43 | 1.00 | 106.8 | 111.4 | 106.0 | 1.01 |
| 50 (after the blizzard) | 1 | 39 | 0.36 | 0.92 | 51.9 | 39.3 | 7 (was 0 during it) | 0.90 (0.76 in it) |
| 50 | 2 | 38 | 0.39 | 1.03 | 91.0 | 55.7 | 49.6 | 1.01 (0.86 in it) |
| 61 (Y6 D1) | 1 | 39 | 0.40 | 0.96 | 53.0 | 42.1 | 39.6 | 0.92 |
| 61 | 2 | 38 | 0.42 | 1.04 | 95.7 | 41.1 | 105.5 | 1.01 |
| 73 (Y7 D1) | 1 | 40 | 0.41 | 0.98 | 32.5 | 60.9 | 14.5 | 0.92 |
| 73 | 2 | 39 | 0.42 | 1.04 | 95.7 | 57.7 | 99.3 | 1.01 |
| 88 (Y8 D4) | 1 | 40 | 0.40 | 0.98 | 32.5 | ~60 | ~30 | 0.92 |
| 88 | 2 | 39 | 0.42 | 1.04 | 57.5 | 92.5 | 99.3 | 1.01 |

- **Wood first (worked):** selling stone bricks and buying wood from day 1 meant I could build hunting cabin x2, a kiln and a lumberjack's hut by day 9. In run 1 I was stuck at 0 wood until day 7.
- **Library from day 1, 4 workers from day 13 (worked, slowly):** ~370 research earned vs ~40 in run 1. That paid for Gravel Paths, Better Axes, Using the Shavings and Apothecary.
- **Hunting over farming (worked):** 9 hunters at ~1.6 food each freed farm workers for the kilns and the library.
- **Saving coal in summer (worked very well):** kilns at full staff in summer/autumn. I entered the blizzard with 125 coal and came out with 50. In run 1 coal hit 0 and productivity fell to 0.76.
- **Gravel paths (worked):** +10% productivity on day 25 for 150 research, 70 labour and 25 stone.
- **No effect:** population and happiness. They ended almost equal (39 vs 40, 0.42 vs 0.40).

Mistakes in run 2, and what I'd do in a third run:
- Stone Tools (100 research) was wasted (no stone income), and I sold stone I later wanted (25 for the gravel upgrade; I had 4.9 left on day 50).
- The library burned again at day 46. I'd keep wood ready to rebuild it the same day (I did) or not over-invest in library size just before.
- I sat on 60-130 gold the whole game. Next time I'd spend it on food so that more people can go to the library, and run a higher food ration for health.
- I'd still like to know what grows a village. I didn't find out.

## 8. Automatic checks
Only 2 warnings on day 18 (food and coal amounts "already used numbers of the new day"), marked "(known: population changes first)". Nothing new.

## 9. Numbers
Day 88 (Y8 D4, summer): population 39, happiness 0.42, health 1.04, treasury 57.52, popular support 0.23, productivity 1.01, research 160. Settlement not lost.
