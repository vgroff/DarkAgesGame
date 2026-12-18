# Review: playing to win (seed 101, Marshlands, intended difficulty, 249 days)

## 1. Story
I played the Scholar (administration 0.8, efficiency 1.14) on Marshlands. The village started out losing food (-17/day) and coal (-22/day) with 20 food in stock, so I cut rations, moved all the kiln workers to the peat bog (no wood needed) and researched Wooden Huts, Stone Tools and Basic Administration. After that the game was a slow climb in productivity, 0.83 → 1.46: tools +0.15, gravel paths +0.13, two noble privileges dropped, two research upgrades. Happiness went 0.53 → 0.78, treasury 10 → 229, population 37 → 40. I never lost control. After about day 120 it was easy and fairly boring: there was nothing left worth building, and research had dried up.

## 2. Potential bugs, issues and exploits
- **Armed soldiers still work.** Seed 101, day 87 (Y8 d3): `arm iron spears 5`. Jobs taken stayed 37/37, and food/coal/treasury changes were the same as in a copy without soldiers, also 5 days later. So an army is free: no lost labour and no upkeep. I expected soldiers to leave their jobs, or to cost something.
- **Floating-point noise in a cost:** `buildings` (day ~25, after researching Brick Houses in a copy) shows "Need 400 labour time, need 290.3560000000001 more". Day 109: "need 15.211000000000112 more", "need 34.26599999999999 more".
- **Wrong numbers in the building list of `status`:** every building that makes the same good shows that good's total stock change, not its own output. For example "Farm 20/20 · 🌾 daily change: -17.144" and "Hunting cabin 3/3 · 🌾 daily change: -17.144"; peat bog and kiln both show the coal total. This reads as if each building loses 17 food.
- **The stock shown already includes today's production, but you can only spend what you had at the start of the day.** Day 12 Y2: the screen showed 56.23 wood, but `build quarry` (needs 50) said "You need 4.063 more wood". Changing a ration also moved the shown coal from 14.03 to 31.51 on the same day. Either show the start-of-day stock or make the projection clear.
- **UI text leaks into the CLI battle view:** "⚔ Battle: bandit raiddrag · resize from corner", and fields run together ("Phase: skirmishRound: 1Ground advantage: 0", "Bow1.2(1 archers)").
- **Harvest names don't match:** the top bar says "Harvest this year: Great", the message says "Harvest: Excellent (+15%)".
- **The wolf event's text doesn't match what happens:** Y2 d6 said "Decrease population by 2", but the population went from 37 to 36 (the internal value lost 2, so this is rounding). Y14 d1 said "by 1" and the displayed population didn't change (38 stayed 38).
- **Internal names leak:** "Wooden Huts (Mud Huts) / Mud Huts's building size: 4 / Output resource: wooden huts", "Dirt Paths (Roads) / Roads's filled jobs". The productivity tooltip has two lines both called "GeneralProductivity bonus" (1.02 and 1.03), which can't be told apart. Noble level 2 is called "extensive nobility" while level 4 is "Extensive noble privileges".

## 3. Difficult, unclear or annoying things
- **`sell <good> 0` is refused** ("has to be a number above 0"). To stop selling you have to buy the same amount. I only found that out from the help text's "Buying more first sells less".
- **`assign` failures are easy to miss.** On day 18 `assign lumber 9` failed silently in my chain (no free jobs), and 3 people were unemployed for 3 days. The message that warns about unemployed workers isn't shown when you advance.
- **Trade agreements are cancelled with no warning.** The agreement I signed on day 33 was cancelled 4 days later at the start of the year, because I didn't have 100 tools on day 1. Later, Village 2 ran out of research (Y12, Y14) and wood (Y16), and every agreement was cancelled. In the end trade was useless, and you only learn this from a message among the harvest messages. It's also not said that delivery is once a year on day 1, the worst day for coal, right after winter.
- **The tavern's food use is hidden.** 1 worker makes 50 entertainment and also uses 5 food and 5 beer. With 36 people it wastes 14 entertainment, and it took all the beer away from the citizens' ration. You only see this after you staff it.
- **Seasons are 3 days long and a year is 12 days.** Nothing says so. At first I planned for seasons of ~90 days. Coal "ideal" swings 0.5 → 1.5 (2.5 in a blizzard) within days. I ran coal down twice (Y2 autumn, Y7 winter at -31/day) before I learnt to plan per year.
- **Culture and religion can only be changed before day 1,** but the tutorial only says "fill all five trait groups". I found the culture list only after the clock was running.
- **Bandit tribute (29-30 gold) is most of a year's income.** The alternative, doing nothing, loses all goods and 2 people (tested on a copy). I couldn't see what the enemy's strength would be before choosing.

## 4. Things I learnt that should have been clear from the start
- A year is 12 days (3 days per season), and coal need changes by season (0.5 / 1 / 1 / 1.5).
- What each building consumes (the tavern uses food and beer, the kiln and toolmaker use wood, the toolmaker uses stone), before you build it, not only after.
- Overflow at full storage is auto-sold, up to a trade limit.
- Trade agreements deliver on day 1 of each year and are cancelled at once if either side is short.
- Health doesn't affect productivity, only population growth, and growth is ~0.0006/day (+3 people in 249 days). I only found this by inspecting.

## 5. Things I learnt by playing that shouldn't be spelt out
- Peat bog = kiln without wood. Hunters make 1.45 base vs the farm's 1.0, so fill the hunting cabins (max size 3) first.
- The happiness exponents decide everything. Beer is 0.2·r^0.5 (a tiny ration is very efficient), coal is convex plus a multiplier (cheap happiness per worker), and food is 0.2·r^1.25 (expensive). So keep food low (0.6-0.75), coal at 1, and beer small.
- Noble privileges are the cheapest source of support (0.14 support for 2.5% productivity), much cheaper than buying happiness.
- The stone toolmaker is the best building early: 2 workers give +0.15 general productivity (~12%) and sellable surplus.
- Gravel paths were the best research: +0.13 productivity (+7.4%) for 150 research, 100 labour and 50 stone.
- Event choices: "destroy fields" in a blight is almost free if you don't use all the farm jobs. "Use the law" is the best answer to intrigue.

## 6. Suggestions and recommendations
- **The mid and late game has no growth engine.** Population barely grows (~1 person per 80 days), research has no income after the starting 1000 (a library worker makes 1.3/day, so Productivity Incentives at 400 takes ~300 worker-days), and the neighbour runs dry. After day ~120 my best move was "advance 12". I'd suggest faster growth when health is high, immigration when happiness is high, or a cheaper research path.
- Treasury piles up (229) with nothing worth buying. Give money a use: buy research, hire mercenaries, fund buildings.
- Make soldiers cost labour or upkeep.
- Show building inputs before building, show each building's own output in `status`, and warn before an agreement is cancelled.
- Let `sell X 0` / `buy X 0` set an exact amount.
- **Best strategy, in my opinion:** Scholar preset → peat bog instead of the kiln → Wooden Huts + Stone Tools + Basic Administration + Larger Axes on day 1 → toolmaker 2 workers → fill the hunting cabins → small beer ration from a brewery → food ~0.6-0.75, coal 1 → drop noble privileges while support stays above ~0.1 → gravel paths as soon as you have 50 stone. Pay bandit tribute.
- **Did the game reward good decisions?** Yes, in the first ~60 days: every numeric choice I made with `inspect` (peat vs kiln, hunters vs farm, coal vs food happiness, gravel paths) paid off as calculated. After that, the decisions available were too small to matter.

## 7. Automatic checks
Nothing new. Everything `checks` reported was marked "(known: ...)": day-change warnings on days 16, 61, 109 and 191 ("population changes first"), and the noble-privilege legitimacy effect-size texts on days 20 and 118 ("effects multiply each other").

## 8. Numbers (day 249 = Year 21, Day 9, Autumn)
Population 40 · Happiness 0.78 (↑0.858, during a warm-spell event) · Health 1.14 · Treasury 229.4 · Popular support 0.15 · General productivity 1.46 · Rebellion support 0. The settlement was not lost.
