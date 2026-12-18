# Review: seed 707, Woodlands, intended difficulty, 215 days (to Day 11, Winter, Year 18)

## 1. Story
I played a Celtic Scholar (no Chieftain), so I went for research and productivity first. The start was a crisis: −18 food/day against a stock of 19, and −22 coal/day against a stock of 15. I fixed it by having no farmers at all: hunting gives 2–2.3× as much food per worker on Woodlands. The other early steps were Wooden Huts and, most important, a toolmaker. After that it was an easy, stable settlement: general productivity went from 0.83 to 1.45, support never went negative, and nobody rebelled. From about day 100 it was dull. The only goal left was a road upgrade, while 155 gold sat unused and population crawled from 37 to 45 (3 of those were nomads). The first ~60 days were fun; after that, little was.

## 2. Potential bugs, issues and exploits
- **Pestilence severity labels are the wrong way round** (seed 707). On Day 4, Summer, Year 5 the event said "Severity: severe (3/3) — health reduced to 46%" (Decrease health by 54%). On Day 6, Summer, Year 8 it said "Severity: moderate (2/3) — health reduced to 14%" (Decrease health by 86.1%). So the "moderate" one was much worse than the "severe" one. I expected a higher severity to mean a bigger cut.
- **You can pay a tribute you can't afford** (seed 707, Day 11, Winter, Year 5, bandit raid, treasury 27.17). "Choice 1: Pay tribute (costs 30 gold)" was accepted and left the treasury at −2.83 (BANKRUPT). I expected the choice to be blocked, or at least to say I'm short of gold. Going bankrupt cost me nothing, because I wasn't buying anything, so this works as a cheap way out of a raid.
- **Weapons can be handed out after the raid is announced.** While the bandit raid event was waiting for an answer (clock stopped), I ran `arm iron spears 5` and then `choose bandit 2`. The 5 spearmen won (6.0 attack against 5.6), with 1 dead and 2 injured. With no soldiers, the same fight lost everything. That makes it free to keep no army at all and arm people only when a raid shows up. (This may be intended, but it combines with "soldiers keep their jobs" from the ALREADY KNOWN list.)
- **The upgrade cost shows "Need 0" when a building is size 0** (new game, seed 707, `preset scholar`, `research Stone Tools`, `buildings`). It shows: "Toolmaker … Upgrade: … Need 0 labour time, Need 0 stone bricks, Need 0 iron". After building one, it showed 50 / 25 / 25. The cost scales with size: Gravel Paths cost 100 labour / 50 stone at size 2 and 150 / 75 at size 3. That's fine, but at size 0 it reads as "free".
- **Trade agreements are never better than the market.** On Day 1, Spring, Year 3, `trade 88 food for 88 wood` was refused with "what you offer is worth 63.37 to it, and what you ask for 112.63". In every proposal I tried, the neighbour valued my goods at the market sell price (0.72) and theirs at the buy price (1.28). So an agreement is the market at the same spread, but fixed for a year and capped at 100. I found no reason to make one.
- Label: `buildings` shows "Wooden Huts' Mud Huts production: 40" after the upgrade.
- Wording: the preset text says "The Centurion: Roman military commander" and "The Druid: Celtic wise-man", but a preset doesn't change the culture (it stays Celtic).
- The treasury line shows "Bankrupt in ~17508 days" when the daily change is −0.002.

## 3. Difficult, unclear or annoying things
- **`advance` stopped with "Stopped: Something happened."** and didn't say what happened. On Day 3, Spring, Year 3 that something was "dry hunting lands" (hunting −50% for 7 days), an event without choices. `read` closed it without showing it. Because I live off hunting, food went from +1 to −13.4/day, and I only noticed a day later. `messages` doesn't list events either.
- The start-of-day stock check (ALREADY KNOWN) refused a build or research about 8 times. Each time I had to move workers around, advance a day, and move them back. Once research was short by 0.448.
- Population is almost fixed: growth is about 0.035–0.07%/day and depends only on health. Housing, happiness and food stocks don't affect it, so building huts beyond the current population does nothing.
- What health does isn't explained. Its effect on productivity is about 1.0 down to a health of about 0.56 (0.99 at 0.56). So health only affects the tiny growth rate and deaths during pestilence.
- Coal per season (spring 1, summer 0.5, autumn 1, winter 1.5, blizzard +1) is only visible as "Ideal Coal" in the season itself. I twice reached winter with too little coal.

## 4. Things I learnt that should have been clear from the start
- **Tools are the biggest lever, and the tutorial doesn't mention them.** Two toolmaker workers, 20 stone and 25 wood raised general productivity from 1.07 to 1.23 (+15%). That is worth about 5.5 workers in a village of 38. Stone runs out after about 30 days, so a quarry has to follow.
- **Roads raise productivity, not just trade.** The tutorial only says "Build Roads to unlock trading". A second Dirt Paths (20 labour) gave +0.02. Gravel Paths (150 research, 100 labour, 50 stone) took productivity from 1.25 to 1.33. Brick Roads took it from 1.38 to 1.45.
- **Happiness stops helping productivity at about 0.4** ("Happiness effect" is 0.99 at 0.38 and 1.0 at 0.42). Above that, happiness only adds to popular support. The tutorial's "rations → happiness → productivity" loop barely exists once you're past 0.4.
- **The tutorial's "rations at 0.6" advice put my support below zero at the start.** On Day 1 with the Scholar preset, food 0.7 / coal 0.6 gave happiness 0.29 and support −0.03. Food 0.75 / coal 0.8 gave +0.06. Coal matters more for happiness than food, because coal is both an addition and a multiplier.
- Seasons are 3 days each and winter coal is 1.5× (in the ALREADY KNOWN list, but it was the main thing that went wrong for me).

## 5. Things I learnt by playing that shouldn't be spelt out
- On Woodlands, food should come from hunting only. A hunter made 2.35 food/day and a farmer 1.20, even in a "Great" harvest. During "dry hunting lands" (−50%), hunters still matched farmers. So bad harvests and crop blight barely mattered to me (I had 0 farmers from about day 75).
- Seen as a cost per 1.0 of support, noble privileges are the cheapest source: each step is about 0.14 legitimacy for 2.5% productivity, about 1 worker. Food is the most expensive: cutting food from 0.8 to 0.55 cost about 0.05 happiness and freed about 5 hunters. So the best plan was to keep 4 noble privileges, run food at 0.55–0.7, and add Wooden Huts (+0.15) and a brewery (3 workers + 3 food for +0.12).
- Food at 0.5–0.55 kept health about 1.0. Below 0.4, health falls fast (0.55 at food 0.3).
- Pestilence: "Quarantine the sick and their families" (−30% productivity for half the time) saved about 2.4 people compared with "Do nothing" (I checked both in copies: 39.21 vs 36.82 people). For the milder 46% version, the difference was only about 0.2 people.
- Bandits: "Do nothing" takes every good and weapon, kills 2 people and damages 2 buildings. Pay the tribute, or arm the iron weapons you start with.
- Research for growth (+3% for 400) pays back slowly. The paths and roads unlocks pay back much faster.

## 6. Suggestions and recommendations
- Give surplus a use. By day 215 I had 155 gold, 321 food and idle labour, and nothing to spend them on. Population growth that responds to happiness or housing, or something to buy with gold, would keep the second half interesting.
- Have the `advance` stop line name the event, and have `read` list what it closed.
- Make pestilence severity monotonic, or show the health cut first.
- Block or warn on tribute payments you can't afford.
- In the tutorial, mention tools and roads as productivity sources. Also say that the ration advice depends on legitimacy, or suggest about 0.75 food / 0.8 coal.
- Give trade agreements some advantage over the market (a better rate, or the neighbour's real needs). Otherwise they aren't worth making.
- Show the coal need per season (for example in the Ideal Coal tooltip for the coming seasons).

**The best strategy on Woodlands (from one game, so partly a guess):** Celtic culture (Foresters: +15% lumber, +10% hunting) with the Scholar preset. At the start, Scholar gives productivity 1.06 against 0.86 for the Chieftain the tutorial suggests. Its 0.07 lower support didn't matter once I had Wooden Huts. Then:
- On day 1, move farmers into hunting cabins.
- Research Wooden Huts, Basic Administration, Larger Axes/Kilns and Stone Tools from the 1000 starting research.
- Build a toolmaker, then a quarry, then Wooden Huts, then a second Dirt Paths.
- Later, research and build Gravel Paths, then Brick Roads.
- Keep food at 0.55–0.7, coal at 0.8, and kiln workers high from autumn to winter.

**Did the game reward good decisions?** Yes, in the numbers: every lever I found moved productivity by a clear, traceable amount, and `inspect` explained every one of them. That was the best part. But after about day 100, better numbers bought nothing.

## 7. Automatic checks
Nothing new. All 4 reported warnings (days 15, 16 and 79) were marked "(known: population changes first)".

## 8. Numbers (Day 11, Winter, Year 18 = day 215)
Population 45 · Happiness 0.64 · Health 1.2 · Treasury 155.41 · General productivity 1.45 · Popular support 0.23 · Rebellion support 0 · Settlement not lost.
