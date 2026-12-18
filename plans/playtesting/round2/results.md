# Play test round 2: results

18 December 2026, night. Three LLM testers played through the command line, on master at 42896b3 (after the round 1 fixes), with the brief in `brief.md`. It is the round 1 brief plus a list of what was already known, so they would look for new things. Their reviews are `review_*.md`, and their games are in `games/<tester>/`: replay one with `node src/cli/play.js history --game <file>` from `dark_ages`. The main games are `game.json` (and for the military tester also `b507.json` and `long.json`); the others are copies made to try different answers.

| Tester | Start | Days played | End |
|---|---|---|---|
| War, raids and events | seed 505 bandits (Centurion) | 81 | lost: food shortage, then rebellion |
| | seed 507 bandits | 139 | 55 people (from 80), happiness 0.51, health 0.86, 307 gold |
| | seed 506 Mountains | 138 | 40 people, happiness 0.48, health 0.99, 136 gold |
| Market, trade and research | seed 606 Farmlands (Merchant Prince) | 154 | 34 people (from 37), happiness 0.46, health 0.88, 31 gold, bankrupt about 8 times |
| Woodlands, to win | seed 707 Woodlands (Scholar) | 215 | 45 people (from 37), happiness 0.64, health 1.2, 155 gold, productivity 0.83 → 1.45 |

One game was lost (the bandit scenario, seed 505: the raid on day 2 took the stock, see below). The automatic checks found nothing new: every warning was the known "population changes first".

## What was said again

Things from round 1 that came back without being asked about, so they are real:
- The game stalls after about 60-100 days (all three): open question 39. The population barely grows (31), gold has no use, and the army has nothing to do between rare raids.
- Hunting beats farming (Woodlands: 2.35 food per hunter against 1.20 per farmer, even in a great harvest): question 40.
- Debt costs nothing (all three, in three different ways): question 35, and new question 58.
- The start-of-day stock check refused things about 8 times in one game: question 37.
- Coal per season isn't visible ahead of time: question 38.

## Bugs, to check and fix

Each to be reproduced on the current master before fixing. These went to a fix agent.

From the war tester:
- Auto-assign "on" doesn't give jobs to people who lose theirs (fire, demolish, raid), although its help says "now and from now on".
- Raid texts and `history` use internal building names ("Mud Huts" for Wooden Huts, "toolmaker" for the Blacksmith (Iron)); "damaged" buildings were destroyed.
- Pestilence choice 2 ("-15% duration") has no effect: 5 × 0.85 = 4.25 is rounded back up to 5.
- On day 2 (only), happiness and health jump straight to their target instead of trending; a "Do nothing" on the day-2 raid took happiness from 0.8 to 0.01 at once.
- `history` numbers event choices from 0, `choose` from 1.
- Disarming into a full store sells and loses weapons with only "Done."; the tooltip calls them "daily production".
- Battle texts that contradict the battle ("your archers hold their fire as your infantry advances" with no infantry); `options battle` shows "You can't: -".
- A stale "N unemployed workers" warning after moving workers in two steps.
- The game-over screen shows a rebellion support (0.33) far below the risk shown the day before (131%).
- Stock rows (stone, bricks, stone weaponry) disappear after a raid, while bows show 0/250.

From the trade tester:
- While bankrupt, the market line shows a purchase order as 0, but it is still stored and comes back by itself when the treasury is positive again; a `sell` then acts on the hidden order.
- `history` writes `sell stone 0` as "buy stone 0.1" and the other way round.
- "Village 1 is experiencing food shortages!" when the player lowered the ration with 105 food in store.
- The research text names "Blacksmith (Iron)" without saying it is the Toolmaker's upgrade.
- Repeated "You are bankrupt!" messages and "Bankrupt in ~0 days" while flipping around 0.
- `inspect` can't reach a line of a nested tooltip by its path.
- A successful trade delivery says nothing, and nothing shows when the next one is due.
- The harvest's effect on the ideal food price isn't in its tooltip.
- A building's maximum size (hunting cabin: 3) shows only when building fails.

From the Woodlands tester:
- Pestilence severity looks the wrong way round: "severe (3/3)" cut health to 46%, "moderate (2/3)" to 14%.
- `advance` stops with "Something happened." without naming the event, and `read` closes an event without choices without showing it.
- "Wooden Huts' Mud Huts production" in `buildings`.
- The preset texts say "Roman military commander" and "Celtic wise-man", but a preset doesn't change the culture.
- "Bankrupt in ~17508 days" at -0.002 a day.
- Upgrade costs show "Need 0" at size 0. Upgrading a size-0 building is free, as you decided (question 4), so only the text changes: "free at size 0".

## Balance and design: for you

New questions 57-70 in `plans/open_questions.md`. The main ones:
- Bandits copy the size of your army, so a bigger army only loses more people (57).
- Debt has no cost: buying, tribute and the rebels' "half your gold" all ignore it (58).
- Diplomacy does nothing for the market or the neighbour, though the Merchant Prince is said to excel at trade (64).
- A trade agreement is never better than the market, so it is only used for research (65).

## What the testers found that works

- Every research effect, privilege and market price formula the trade tester checked matched its text (listed in `review_trade.md`, "Verified as correct").
- The battles were "the most fun part of the game", and a good general wins every fair fight.
- The Woodlands tester found a clear strategy (tools, roads, hunting, noble privileges, Wooden Huts and beer), and `inspect` explained every lever.
