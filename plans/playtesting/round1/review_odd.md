# Review: odd-inputs tester (seed 303, Marshlands)

## 1. Story
My settlement had a garbage name ("<b>Bog;DROP TABLE</b> 💀 ąčę") and a Druid as leader. On day 1 I spent nearly all 1000 research and wasted wood on a library I didn't need. For the next 10 years it was a coal-and-wood death spiral. Popular support hovered around 0, total rebellion support crept up to 0.34, and I was permanently bankrupt at -14 to -58 gold because I kept using an overdraft trick. Things stabilised around year 8, once I had Wooden Huts and had worked out that coal is the main happiness lever. I survived 126 days without growing: population went from 37 to 36. Side games ended badly. The untouched village rebelled on day 30, a village with nobody working rebelled in 7 days, coal ration 0 lost the game in 4 days, and fleeing the first bandit raid (easy difficulty) gave 41% rebellion support on day 2. It was hard, often more frustrating than fun. Finding the edge cases was fun.

## 2. Potential bugs, issues and exploits

1. **Overdraft exploit: buying with no money.** Seed 303. On day 1 of Year 2, with 10 gold, `buy wood 1` put the treasury at -13.61. In a copy, with 10 gold, `buy food 1; buy coal 1; buy stone 1; buy stone weaponry 1` put it at **-123.76**, and all the goods arrived. In the main game, on Y4 D9 with **0.26 gold**, I bought 58 gold of coal, food and wood. Being bankrupt has no penalty except that purchases stop; I checked support, legitimacy and happiness. You can sell until the treasury is positive and then do it again. I expected purchases to be capped by the treasury, or debt to cost something.
2. **Upgrading Mud Huts to Wooden Huts made 2 peat-bog workers unemployed.** Seed 303, Y7 D7, after `read` (event "dry hunting lands"), `upgrade mud` changed Peat bog from 6/6 to 4/6 and showed Unemployed: 2. Repro file: `d77.json` in my folder (`advance`, `read`, `upgrade mud`). Any other action on that day (ration, build library) did not do it. I could not reproduce it in a fresh game. My guess: the fire on Y2 D4 killed 2 people, and the upgrade triggers a late reconcile of the workers.
3. **Soldiers come from nowhere.** Main game, Y10: 36 people, Jobs taken 36, Unemployed 0. After `arm iron spears 4` I had 4 soldiers, and the jobs and population stayed the same. Bandits scenario (seed 7): 80 people with 80 jobs taken, plus 18 soldiers. Either soldiers are free extra people, or the display is wrong.
4. **Army strength doesn't match the battle.** Bandits seed 7: `army` says "Army strength: 27, 18×1.2 from iron spears & short bows". 18×1.2 is 21.6, which is the "Total" the battle screen shows.
5. **Garbled battle screen.** "⚔ Battle: bandit raid**drag · resize from corner**" and "Phase: skirmishRound: 1Ground advantage: 0" (no separators). Bandits seed 7, day 2, `choose 2`.
6. **Event text doesn't match the result.** Wolf attack (seed 303, Y7 D12), choice 2 lists "40% success" and "19.8% major failure". I got "**Rolled major success**", an outcome that wasn't listed. The other ~40% is not described at all. Also "There is a 40% **of** success" and a stray empty line.
7. **Harvest names don't match.** The top bar says "Harvest this year: **Great**" while the message says "Harvest: **Excellent** (+15%)" (seed 303, Y3 and Y5 D1; also the idle game). Also "Very poor" next to "Very Poor".
8. **Tooltip totals don't match their own terms.** Trending values show the current value at the bottom of the tooltip, while the terms add up to the target. For example, Happiness "0.44 (↓0.299)" lists 0.05+0.09+0.15+0.07, ×0.8, ×1.05 = 0.30, then ends "**= 0.44**" (Y11 D1). The same happens with health "= 0.24" when the terms give 0.253 (lazy game).
9. **Trend arrows point the wrong way.** "Happiness: 0.44 (↑0.437)", "0.09 (↑0.086)", "Health 0.06 (↑0.055)": the arrow points up while the target is below the current value (day 1 and 2 of seed 303, after ration changes).
10. **Raw JSON in error messages.** `choose 0` gives `That doesn't exist: {"type":"chooseForEvent","event":"rats in storage","index":-1}`. `cancel-trade 1` with no trades gives `{"type":"cancelTrade","index":0}`. `choose 1.5` is not rejected as "not a whole number", but becomes index 0.5.
11. **Rats event with nothing in it.** "Rats got into the food stores and ate **0** units of food… has following effects:" followed by nothing (Y4 D5, food stock 0). It stopped the clock for nothing.
12. **Event durations don't count down.** "dry hunting lands will last for 8 days" on Y7 D7, and still "8 days" on Y8 D1.
13. **Tooltip without names or explanation.** "Jobs taken" lists five "Filled jobs: N — Set by leader" with no building names. "Total rebellion support" only shows "Turn start: 0.24": nothing about how it builds up, that it never goes down, or what the risk % means. "Leader Diplomacy effect" shows "Added diplomacy scaled by  with scale 0.1 0+0.02 -> 0.02" (double space, raw formula). "Round to decimal with 3" at depth 2 opens an "Init base value: 3".
14. **Total rebellion support only goes up.** With support at +0.04 to +0.18 for many years, it stayed at 0.24, and later 0.34, and the warning "rebellion risk 34%" stayed up the whole game even with positive support. If this is intended, the tooltip should say so. If not, it is a bug.
15. **Bankruptcy hides your buy orders, and leftovers are lost.** While bankrupt, the market line shows "Buying % of coal: 0/0.5". I read that as not buying, but a buy of 0.5 was still set and would start again as soon as the treasury was positive. Also, `sell coal 0.1` on top of a buy of 0.05 gives 0, not sell 0.05, so the leftover is dropped (Y4 D5–D9).
16. **Demolishing a size-1 storage sets every capacity to 0** and auto-sells up to 18.43 of each good, including iron, stone bricks and iron weaponry, which the market screen doesn't list (`sell iron` is refused with "You can't make iron yet"). 10 gold became 144 gold on day 1, and the rest of the stock was lost. That is a way to liquidate goods you can't sell, but you lose a lot.
17. **No length limit or sanitising for names.** A 300-character faction name is accepted and stretches every screen. HTML in the settlement name is shown as is ("<b>…</b>"). If the GUI renders it as HTML, that is an injection.
18. Messages don't keep events: after `read`, the fire, wolves and rats are gone from `messages`. A stale "food shortage!" message stayed from a ration of -3 that I had already undone.

## 3. Difficult, unclear or annoying things
- **The stock shown is the end of today, but building uses the stock at the start of today.** "Wood: 100.23(+4.19)" and then `upgrade` says "You need 3.962 more wood". `buildings` says "need another 50" while the status shows 14.71 wood. The number in brackets has already been added. This caught me several times.
- **The current day is "live"**: changing workers or rations changes today's stock, health and happiness right away. On day 1, `ration food -3` (stored as 0) dropped happiness from 0.53 to 0.04 and health from 1.3 to 0.06 at once, before the clock started. Worsening is sometimes instant (bandit raid: health 1.38 to 0.02) and sometimes gradual (blizzard: 0.48 to 0.44 a day). The tutorial's "drift" doesn't describe this.
- A year is 12 days (3 per season). I only found that out by watching the date. Coal demand doubles in autumn and is 1.5× in winter, so stockpiling has to happen within 6 days.
- `downgrade` ("Undo the last upgrade") gives back nothing: 200 labour and 100 wood are gone. Demolishing also refunds nothing.
- `ration food 5` at ration 1 is refused with "Everyone already gets a full ration", while `ration food 1e9` from -3 is accepted and capped. `ration food -3` is accepted.
- `inspect food ration` is ambiguous even though the screen calls it "Food ration".
- The status shows unbuilt buildings ("Tavern 0/0 · 🎭 excess: 0 · size 0"). Every building line in the same group shows the whole resource change ("Hunting cabin 🌾 daily change: -17.144", the same as Farm), not what the building adds.
- `options apothecary` also prints "advance: yes".
- A tavern with 2 workers produces nothing without beer, and that is only visible in the tooltip of its production.

## 4. Things you learnt that should have been clear from the start
- Seasons last 3 days, and winter needs 1.5× coal (2× in a blizzard).
- The Marshlands start is in deficit: food -17/day with 19.9 in stock, coal -22/day with 15 in stock. An untouched village rebels on day 30.
- Peat bog makes about 3.2 coal per worker without wood. The charcoal kiln makes 3.15 but eats 0.95 wood per worker.
- Bankruptcy only blocks purchases.
- Auto-assign fills farm, hunting cabin, charcoal kiln and peat bog, but not the lumberjack, so the kiln starves.

## 5. Things you learnt by playing that shouldn't be spelt out
- Coal is a much bigger lever on happiness than food: it adds 0.25 and also multiplies by 0.5–1.
- Wooden Huts add +0.15 happiness, which is the way out of the spiral.
- Hunting cabins produce more per worker than farms.

## 6. Suggestions and recommendations
- Cap purchases by the treasury, or charge interest on debt.
- Show the stock at the start of the day next to the end of the day, or make build costs use the shown amount.
- Explain total rebellion support and how it decays, or make it decay.
- Validate integers in `choose` and `cancel-trade`, and replace the raw JSON errors.
- Count event durations down, hide "0 food" events, and list all the outcomes of a choice.
- Have auto-assign keep the inputs of a building (wood for the kiln) in mind.
- Limit name length and escape HTML.

## 7. Automatic checks
Nothing new. Everything reported was "(known: population changes first)": day-change warnings for food, coal, stone, treasury, population and total rebellion support, including village 2.

## 8. Numbers
Main game (seed 303, Marshlands): Day 6, Summer, Year 11 (126 days). Population 36, happiness 0.49, health 0.95, treasury -14.01 (bankrupt), settlement not lost. Total rebellion support 0.34.
